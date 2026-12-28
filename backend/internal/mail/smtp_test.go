package mail

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeServer speaks just enough SMTP to see what a mail server would get.
type fakeServer struct {
	implicitTLS, noTLS bool
	auth               string // offered mechanisms
	refuse             string // command that is refused
	refusal            string // answer to it, if not the default
	silent             bool

	mu         sync.Mutex
	plainLogin bool
	login      string
	password   string
	from, to   string
	data       string
	delivered  []string
}

func (f *fakeServer) start(t *testing.T) (address string, client *tls.Config) {
	t.Helper()
	certs := httptest.NewUnstartedServer(nil)
	certs.StartTLS()
	t.Cleanup(certs.Close)
	server := &tls.Config{Certificates: certs.TLS.Certificates}
	client = certs.Client().Transport.(*http.Transport).TLSClientConfig

	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = l.Close() })
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			if f.implicitTLS {
				conn = tls.Server(conn, server)
			}
			go f.serve(conn, server)
		}
	}()
	return l.Addr().String(), client
}

func (f *fakeServer) serve(conn net.Conn, config *tls.Config) {
	defer func() { _ = conn.Close() }()
	if f.silent {
		time.Sleep(5 * time.Second)
		return
	}
	r := bufio.NewReader(conn)
	reply := func(s string) { _, _ = fmt.Fprintf(conn, "%s\r\n", s) }
	read := func() string {
		s, _ := r.ReadString('\n')
		return strings.TrimRight(s, "\r\n")
	}
	encrypted := f.implicitTLS
	reply("220 fake")
	for {
		line := read()
		verb, rest, _ := strings.Cut(line, " ")
		if verb == "" {
			return
		}
		if f.refuse != "" && strings.HasPrefix(line, f.refuse) {
			if f.refusal == "" {
				f.refusal = "550 5.7.1 no, mia@example.org"
			}
			reply(f.refusal)
			continue
		}
		f.mu.Lock()
		switch verb {
		case "EHLO":
			reply("250-fake")
			if !encrypted && !f.noTLS {
				reply("250-STARTTLS")
			}
			reply("250 AUTH " + f.auth)
		case "STARTTLS":
			reply("220 go")
			conn = tls.Server(conn, config)
			r = bufio.NewReader(conn)
			encrypted = true
		case "AUTH":
			f.plainLogin = !encrypted
			mechanism, initial, _ := strings.Cut(rest, " ")
			decode := func(s string) string {
				raw, _ := base64.StdEncoding.DecodeString(s)
				return string(raw)
			}
			if mechanism == "PLAIN" {
				parts := strings.Split(decode(initial), "\x00")
				f.login, f.password = parts[1], parts[2]
			} else {
				reply("334 VXNlcm5hbWU6")
				f.login = decode(read())
				reply("334 UGFzc3dvcmQ6")
				f.password = decode(read())
			}
			if f.password != "geheim" {
				reply("535 5.7.8 wrong password for " + f.login)
			} else {
				reply("235 ok")
			}
		case "MAIL":
			f.from = rest
			reply("250 ok")
		case "RCPT":
			f.to = rest
			reply("250 ok")
		case "DATA":
			reply("354 go")
			for {
				s := read()
				if s == "." {
					break
				}
				f.data += s + "\n"
			}
			f.delivered = append(f.delivered, strings.Trim(f.to, "TO:<>"))
			reply("250 ok")
		case "QUIT":
			reply("221 bye")
			f.mu.Unlock()
			return
		default:
			reply("250 ok")
		}
		f.mu.Unlock()
	}
}

// deliver sends one mail through the server, whatever host and port the account names.
func (f *fakeServer) deliver(t *testing.T, port int, password string) error {
	t.Helper()
	address, config := f.start(t)
	s := sender{tls: config, dialTo: address}
	return s.send(context.Background(), account{
		host: "example.com", port: port, username: "verein", password: password, senderAddress: "info@verein.example", senderName: "TTV Mühlheim",
	}, message{to: "mia@example.org", subject: "Grüße", text: "Schöne Grüße"})
}

func TestMailsGoOutEncryptedAndWithLogin(t *testing.T) {
	for _, auth := range []string{"PLAIN LOGIN", "LOGIN XOAUTH2"} {
		for _, port := range []int{465, 587} {
			t.Run(fmt.Sprintf("%s on %d", auth, port), func(t *testing.T) {
				f := &fakeServer{auth: auth, implicitTLS: port == 465}
				if err := f.deliver(t, port, "geheim"); err != nil {
					t.Fatal(err)
				}
				if f.login != "verein" || f.plainLogin {
					t.Errorf("login %q, unencrypted: %v", f.login, f.plainLogin)
				}
				if !strings.Contains(f.from, "<info@verein.example>") || !strings.Contains(f.to, "<mia@example.org>") {
					t.Errorf("wrong envelope: %q, %q", f.from, f.to)
				}
				for _, want := range []string{"<info@verein.example>", "=?UTF-8?", "Message-ID: <", "@verein.example>", "Date: "} {
					if !strings.Contains(f.data, want) {
						t.Errorf("%q is missing in\n%s", want, f.data)
					}
				}
			})
		}
	}
}

func TestFailuresAreToldApartWithoutPersonalData(t *testing.T) {
	for name, tt := range map[string]struct {
		server   *fakeServer
		port     int
		password string
		want     error
	}{
		"wrong password":             {&fakeServer{auth: "PLAIN"}, 587, "falsch", errLogin},
		"wrong password with LOGIN":  {&fakeServer{auth: "LOGIN", implicitTLS: true}, 465, "falsch", errLogin},
		"no password login":          {&fakeServer{auth: "XOAUTH2"}, 587, "geheim", errLogin},
		"no encryption offered":      {&fakeServer{auth: "PLAIN", noTLS: true}, 587, "geheim", errInsecure},
		"plain server on port 465":   {&fakeServer{auth: "PLAIN"}, 465, "geheim", errInsecure},
		"sender address not allowed": {&fakeServer{auth: "PLAIN", refuse: "MAIL"}, 587, "geheim", errSender},
		"recipient refused for now":  {&fakeServer{auth: "PLAIN", refuse: "RCPT", refusal: "451 4.7.1 later"}, 587, "geheim", errLater},
		"login refused for now":      {&fakeServer{auth: "PLAIN", refuse: "AUTH", refusal: "454 4.7.0 later"}, 587, "geheim", errUnreachable},
		"recipient refused":          {&fakeServer{auth: "PLAIN", refuse: "RCPT"}, 587, "geheim", errRefused},
	} {
		t.Run(name, func(t *testing.T) {
			err := tt.server.deliver(t, tt.port, tt.password)
			if !errors.Is(err, tt.want) {
				t.Fatalf("got %v, want %v", err, tt.want)
			}
			if strings.Contains(err.Error(), "example") || strings.Contains(err.Error(), "verein") {
				t.Errorf("the error contains personal data: %v", err)
			}
			if tt.server.plainLogin {
				t.Error("the password went out unencrypted")
			}
		})
	}
}

func TestUntrustedCertificateIsRefused(t *testing.T) {
	f := &fakeServer{auth: "PLAIN", implicitTLS: true}
	address, _ := f.start(t)
	s := sender{tls: &tls.Config{MinVersion: tls.VersionTLS12}, dialTo: address}
	err := s.send(context.Background(), account{host: "example.com", port: 465, username: "a", password: "b", senderAddress: "a@b.example", senderName: "A"},
		message{to: "mia@example.org"})
	if !errors.Is(err, errInsecure) || f.password != "" {
		t.Errorf("got %v, password sent: %v", err, f.password != "")
	}
}

func TestSilentServerDoesNotBlock(t *testing.T) {
	f := &fakeServer{silent: true}
	address, config := f.start(t)
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	start := time.Now()
	err := sender{tls: config, dialTo: address}.send(ctx, account{host: "example.com", port: 587, senderAddress: "a@b.example", senderName: "A"}, message{to: "mia@example.org"})
	if !errors.Is(err, errUnreachable) || time.Since(start) > 3*time.Second {
		t.Errorf("got %v after %s", err, time.Since(start))
	}
}

func TestOnlyPublicAddressesAreReached(t *testing.T) {
	for _, address := range []string{
		"127.0.0.1:587", "10.0.0.5:587", "172.30.10.2:465", "192.168.1.1:587", "169.254.169.254:587", "168.63.129.16:587", "100.64.0.1:587",
		"0.0.0.0:587", "224.0.0.1:587", "255.255.255.255:587", "[::1]:587", "[::]:587", "[fe80::1]:587", "[fd00::1]:587",
		"[::ffff:127.0.0.1]:587", "[::ffff:10.0.0.1]:587", "[64:ff9b::7f00:1]:587", "[2002:7f00:1::]:587", "52.97.0.1:25", "52.97.0.1:5432",
	} {
		if onlyPublic("tcp", address, nil) == nil {
			t.Errorf("%s was allowed", address)
		}
	}
	for _, address := range []string{"52.97.0.1:587", "212.227.15.158:465", "[2603:1026::1]:587"} {
		if err := onlyPublic("tcp", address, nil); err != nil {
			t.Errorf("%s: %v", address, err)
		}
	}
	err := sender{tls: &tls.Config{MinVersion: tls.VersionTLS12}, control: onlyPublic}.send(context.Background(),
		account{host: "localhost", port: 587, senderAddress: "a@b.example", senderName: "A"}, message{to: "mia@example.org"})
	if !errors.Is(err, errUnreachable) {
		t.Errorf("a name that leads to this machine must be refused: %v", err)
	}
}
