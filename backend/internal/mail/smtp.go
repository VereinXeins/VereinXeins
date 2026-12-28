package mail

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/textproto"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/google/uuid"
	gomail "github.com/wneessen/go-mail"
)

const (
	implicitTLSPort = 465
	sendTimeout     = 20 * time.Second
)

type account struct {
	host, username, password  string
	port                      int
	senderAddress, senderName string
}

type message struct {
	to, subject, text string
	// id lets mail programs recognize a mail that went out twice. A new one is made if it is empty.
	id string
}

// Reasons why a mail server did not take a mail. The caller explains them to people.
var (
	errUnreachable = errors.New("mail server cannot be reached")
	errInsecure    = errors.New("no secure connection to the mail server")
	errLogin       = errors.New("mail server refused the login")
	errRefused     = errors.New("mail server refused the mail")
	// errSender and errLater are refusals too, but not because of this one mail and not for good.
	errSender = fmt.Errorf("%w: it does not let the mailbox send", errRefused)
	errLater  = fmt.Errorf("%w: it may take it later", errRefused)
)

type sender struct {
	tls *tls.Config
	// control sees the address a connection really goes to, after the name was resolved.
	control func(network, address string, c syscall.RawConn) error
	// sandbox is a local server that takes all mails instead of the one of the club, without login and encryption.
	sandbox string
	// dialTo replaces the address of the mail server in tests.
	dialTo string
}

func (s sender) send(ctx context.Context, a account, m message) error {
	ctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	msg, err := compose(a, m)
	if err != nil {
		return err
	}
	client, err := s.client(ctx, a)
	if err != nil {
		return err
	}
	if err := client.DialWithContext(ctx); err != nil {
		return dialReason(err)
	}
	// The mail is already accepted or refused, so a failing goodbye changes nothing.
	defer func() { _ = client.Close() }()
	if err := client.Send(msg); err != nil {
		var failed *gomail.SendError
		if errors.As(err, &failed) && failed.ErrorCode() != 0 {
			reason := errRefused
			if failed.Reason == gomail.ErrSMTPMailFrom {
				reason = errSender
			} else if failed.IsTemp() {
				reason = errLater
			}
			return fmt.Errorf("%w (%d)", reason, failed.ErrorCode())
		}
		return errUnreachable
	}
	return nil
}

func compose(a account, m message) (*gomail.Msg, error) {
	msg := gomail.NewMsg(gomail.WithNoDefaultUserAgent())
	if err := msg.FromFormat(a.senderName, a.senderAddress); err != nil {
		return nil, fmt.Errorf("%w: sender address is not valid", errRefused)
	}
	if err := msg.To(m.to); err != nil {
		return nil, fmt.Errorf("%w: address of the recipient is not valid", errRefused)
	}
	// Names that people enter can contain line breaks.
	msg.Subject(strings.Join(strings.Fields(m.subject), " "))
	msg.SetDate()
	// Keeps absence notes of the recipients from answering.
	msg.SetGenHeader("Auto-Submitted", "auto-generated")
	if m.id == "" {
		m.id = uuid.NewString()
	}
	msg.SetMessageIDWithValue(m.id + "@" + domain(a.senderAddress))
	msg.SetBodyString(gomail.TypeTextPlain, m.text)
	return msg, nil
}

func domain(address string) string { return address[strings.LastIndex(address, "@")+1:] }

func (s sender) client(ctx context.Context, a account) (*gomail.Client, error) {
	options := []gomail.Option{
		gomail.WithTimeout(sendTimeout), gomail.WithoutNoop(), gomail.WithHELO(domain(a.senderAddress)), gomail.WithPort(a.port),
	}
	if s.sandbox != "" {
		options = append(options, gomail.WithTLSPolicy(gomail.NoTLS), gomail.WithDialContextFunc(s.dial(ctx, s.sandbox)))
	} else {
		config := s.tls.Clone()
		config.ServerName = a.host
		dial := s.dial(ctx, s.dialTo)
		if a.port == implicitTLSPort {
			dial = encrypted(dial, config)
			options = append(options, gomail.WithSSL())
		} else {
			options = append(options, gomail.WithTLSPolicy(gomail.TLSMandatory))
		}
		options = append(options, gomail.WithTLSConfig(config), gomail.WithDialContextFunc(dial),
			gomail.WithUsername(a.username), gomail.WithPassword(a.password),
			gomail.WithOpportunisticSMTPAuth(gomail.SMTPAuthPlain, gomail.SMTPAuthLogin, gomail.SMTPAuthCramMD5))
	}
	client, err := gomail.NewClient(a.host, options...)
	if err != nil {
		return nil, fmt.Errorf("create mail client: %w", err)
	}
	return client, nil
}

type dialFunc = func(ctx context.Context, network, address string) (net.Conn, error)

// dial closes the connection when the mail is given up, because the library waits for answers without a context.
func (s sender) dial(mail context.Context, instead string) dialFunc {
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		if instead != "" {
			address = instead
		}
		conn, err := (&net.Dialer{Control: s.control}).DialContext(ctx, network, address)
		if err != nil {
			return nil, err
		}
		context.AfterFunc(mail, func() { _ = conn.Close() })
		return conn, nil
	}
}

// encrypted is needed because the mail library leaves TLS on port 465 to a dialer of its caller.
func encrypted(dial dialFunc, config *tls.Config) dialFunc {
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		conn, err := dial(ctx, network, address)
		if err != nil {
			return nil, err
		}
		secure := tls.Client(conn, config)
		if err := secure.HandshakeContext(ctx); err != nil {
			_ = conn.Close()
			return nil, fmt.Errorf("%w: %w", errInsecure, err)
		}
		return secure, nil
	}
}

// dialReason keeps the answer of the server out of the error, because it can contain addresses.
func dialReason(err error) error {
	var reply *textproto.Error
	var header tls.RecordHeaderError
	var certificate *tls.CertificateVerificationError
	var unknown x509.UnknownAuthorityError
	var alert tls.AlertError
	switch {
	case errors.Is(err, errInsecure):
		return errInsecure
	case errors.As(err, &reply) && reply.Code < 500:
		return fmt.Errorf("%w (%d)", errUnreachable, reply.Code)
	case errors.As(err, &reply) && strings.Contains(err.Error(), "SMTP AUTH"):
		return fmt.Errorf("%w (%d)", errLogin, reply.Code)
	case errors.Is(err, gomail.ErrNoSupportedAuthDiscovered), strings.Contains(err.Error(), "does not support SMTP AUTH"):
		return fmt.Errorf("%w (no known way to log in)", errLogin)
	case errors.As(err, &header), errors.As(err, &certificate), errors.As(err, &unknown), errors.As(err, &alert),
		strings.Contains(err.Error(), "STARTTLS"):
		return errInsecure
	}
	return errUnreachable
}

// Public by their number, but only meant for machines inside a cloud or for reaching IPv4 addresses in disguise.
var hiddenNetworks = []netip.Prefix{
	netip.MustParsePrefix("168.63.129.16/32"), // Azure services of the virtual machine
	netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("2001::/32"),
}

// onlyPublic keeps admins of a club from reaching services on or next to the server through these settings.
func onlyPublic(_, address string, _ syscall.RawConn) error {
	target, err := netip.ParseAddrPort(address)
	if err != nil {
		return fmt.Errorf("parse address: %w", err)
	}
	ip := target.Addr().Unmap()
	hidden := slices.ContainsFunc(hiddenNetworks, func(n netip.Prefix) bool { return n.Contains(ip) })
	if hidden || !ip.IsGlobalUnicast() || ip.IsPrivate() || !validPort(int(target.Port())) {
		return errors.New("address " + strconv.Quote(ip.String()) + " is not public")
	}
	return nil
}

func validPort(port int) bool { return port == implicitTLSPort || port == 587 }
