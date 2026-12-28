package app_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
)

var mailKey = strings.Repeat("k", 48)

func newMailEnv(t *testing.T, sandbox string) *env {
	t.Helper()
	return newEnvWith(t, app.Options{SessionTTL: time.Hour, Mail: mail.Options{Key: mailKey, Sandbox: sandbox}})
}

func mailboxInput(version int64, password string) api.UpdateMailboxRequest {
	in := api.UpdateMailboxRequest{
		Version: version, Host: "smtp.example.org", Port: 587, Username: "info@example.org", SenderAddress: "info@example.org", SenderName: "TTV Musterhausen",
	}
	if password != "" {
		in.Password = &password
	}
	return in
}

// startSandbox takes one mail after the other like a local test server and passes on what it got.
func startSandbox(t *testing.T) (address string, mails <-chan string) {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = l.Close() })
	out := make(chan string, 10)
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			r := bufio.NewReader(conn)
			reply := func(s string) { _, _ = fmt.Fprintf(conn, "%s\r\n", s) }
			reply("220 sandbox")
			var got strings.Builder
			for {
				line, err := r.ReadString('\n')
				if err != nil {
					break
				}
				got.WriteString(line)
				switch strings.TrimSpace(line) {
				case "DATA":
					reply("354 go")
					for line != ".\r\n" && err == nil {
						line, err = r.ReadString('\n')
						got.WriteString(line)
					}
					out <- got.String()
				case "QUIT":
					reply("221 bye")
					continue
				}
				reply("250 ok")
			}
			_ = conn.Close()
		}
	}()
	return l.Addr().String(), out
}

func getMailbox(c *client) api.MailboxState {
	c.env.t.Helper()
	var state api.MailboxState
	c.mustDo(http.StatusOK, "GET", "/t/mailbox", nil, &state)
	return state
}

func TestMailboxIsSetUpTestedAndRemoved(t *testing.T) {
	sandbox, mails := startSandbox(t)
	e := newMailEnv(t, sandbox)
	admin := setupAdmin(t, e)
	if state := getMailbox(admin); !state.Available || state.Mailbox != nil {
		t.Fatalf("a new club must start without a mailbox: %+v", state)
	}
	admin.expectError(http.StatusNotFound, "not_found", "POST", "/t/mailbox/test", nil)
	admin.expectError(http.StatusNotFound, "not_found", "DELETE", "/t/mailbox", nil)

	in := mailboxInput(0, "geheim")
	in.Host, in.SenderName = "SMTP.example.org", "  TTV Musterhausen "
	var raw json.RawMessage
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", in, &raw)
	var saved api.Mailbox
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Version != 1 || saved.TestedAt != nil || *saved.Host != "smtp.example.org" || saved.Kind != api.Smtp || saved.SenderName != "TTV Musterhausen" {
		t.Errorf("unexpected mailbox: %+v", saved)
	}
	if strings.Contains(string(raw), "geheim") || strings.Contains(string(raw), "assword") {
		t.Errorf("the answer contains the password: %s", raw)
	}

	var tested api.Mailbox
	admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, &tested)
	if tested.TestedAt == nil || tested.Version != 1 {
		t.Errorf("mailbox is not marked as tested: %+v", tested)
	}
	if got := <-mails; !strings.Contains(got, "MAIL FROM:<info@example.org>") || !strings.Contains(got, "RCPT TO:<admin@example.org>") {
		t.Errorf("wrong mail:\n%s", got)
	}

	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, ""), &saved)
	if saved.TestedAt == nil || saved.Version != 1 || auditCount(e, "mailbox.updated") != 1 {
		t.Errorf("unchanged input must not count as a change: %+v", saved)
	}
	renamed := mailboxInput(1, "")
	renamed.SenderName = "Vorstand"
	var changed api.Mailbox
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", renamed, &changed)
	if changed.TestedAt != nil || changed.Version != 2 {
		t.Errorf("a changed mailbox must be tested again: %+v", changed)
	}
	admin.expectError(http.StatusConflict, "outdated", "PUT", "/t/mailbox", mailboxInput(1, ""))
	admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)

	admin.mustDo(http.StatusNoContent, "DELETE", "/t/mailbox", nil, nil)
	if getMailbox(admin).Mailbox != nil {
		t.Error("the mailbox was not removed")
	}
	for action, want := range map[string]int{"mailbox.updated": 2, "mailbox.tested": 2, "mailbox.deleted": 1} {
		if n := auditCount(e, action); n != want {
			t.Errorf("%s: %d entries, want %d", action, n, want)
		}
	}
}

func TestMailboxPasswordStaysSecret(t *testing.T) {
	e := newMailEnv(t, "")
	admin := setupAdmin(t, e)
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/mailbox", mailboxInput(0, ""))
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, "geheim"), nil)

	for name, change := range map[string]func(*api.UpdateMailboxRequest){
		"host":     func(in *api.UpdateMailboxRequest) { in.Host = "smtp.example.com" },
		"port":     func(in *api.UpdateMailboxRequest) { in.Port = 465 },
		"username": func(in *api.UpdateMailboxRequest) { in.Username = "andere@example.org" },
	} {
		t.Run(name, func(t *testing.T) {
			in := mailboxInput(1, "")
			change(&in)
			admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/mailbox", in)
		})
	}

	var stored, log string
	ctx := context.Background()
	if err := e.owner.QueryRow(ctx, "SELECT encode(password, 'escape') FROM tenant_mailboxes").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if err := e.owner.QueryRow(ctx, "SELECT string_agg(summary || details::text, ' ') FROM audit_log WHERE action LIKE 'mailbox.%'").Scan(&log); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(stored, "geheim") || strings.Contains(log, "geheim") || strings.Contains(log, "example.org") {
		t.Errorf("stored %q, log %q", stored, log)
	}
}

func TestMailboxInputIsValidated(t *testing.T) {
	e := newMailEnv(t, "")
	admin := setupAdmin(t, e)
	for name, change := range map[string]func(*api.UpdateMailboxRequest){
		"port":           func(in *api.UpdateMailboxRequest) { in.Port = 25 },
		"host with port": func(in *api.UpdateMailboxRequest) { in.Host = "smtp.example.org:25" },
		"single label":   func(in *api.UpdateMailboxRequest) { in.Host = "db" },
		"sender":         func(in *api.UpdateMailboxRequest) { in.SenderAddress = "info" },
		"blank name":     func(in *api.UpdateMailboxRequest) { in.SenderName = " " },
		"line break":     func(in *api.UpdateMailboxRequest) { in.SenderName = "TTV\r\nBcc: mia@example.org" },
	} {
		t.Run(name, func(t *testing.T) {
			in := mailboxInput(0, "geheim")
			change(&in)
			admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/mailbox", in)
		})
	}
}

func TestInternalServersAreNotReachedByTestMails(t *testing.T) {
	e := newMailEnv(t, "")
	admin := setupAdmin(t, e)
	in := mailboxInput(0, "geheim")
	in.Host = "127.0.0.1"
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", in, nil)
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/test", nil)
	if getMailbox(admin).Mailbox.TestedAt != nil || auditCount(e, "mailbox.tested") != 0 {
		t.Error("a failed test mail counts as tested")
	}
}

func TestMailboxNeedsAKeyOnTheServer(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	if getMailbox(admin).Available {
		t.Error("mailboxes are offered without a key")
	}
	admin.expectError(http.StatusConflict, "conflict", "PUT", "/t/mailbox", mailboxInput(0, "geheim"))
	admin.expectError(http.StatusConflict, "conflict", "POST", "/t/mailbox/test", nil)
}

func TestMailboxBelongsToAdminsOfTheTenant(t *testing.T) {
	e := newMailEnv(t, "")
	admin := setupAdmin(t, e)
	first := e.tenant
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, "geheim"), nil)

	berta, _ := signIn(admin, "berta", api.Contributor)
	carl, _ := signIn(admin, "carl", api.Admin)
	foreign := addTenant(e, "Fremd", adminID(admin), api.Admin)
	refused := func(c *client, tenant uuid.UUID) {
		t.Helper()
		c.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(tenant, "mailbox"), nil)
		c.expectError(http.StatusForbidden, "forbidden", "PUT", tenantPath(tenant, "mailbox"), mailboxInput(1, "x"))
		c.expectError(http.StatusForbidden, "forbidden", "DELETE", tenantPath(tenant, "mailbox"), nil)
		c.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(tenant, "mailbox/test"), nil)
	}
	refused(berta, first)
	refused(carl, foreign)
	refused(carl, uuid.New())
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/t/mailbox", nil)

	e.tenant = foreign
	if getMailbox(admin).Mailbox != nil {
		t.Error("the mailbox of another tenant is visible")
	}
	admin.expectError(http.StatusNotFound, "not_found", "DELETE", "/t/mailbox", nil)
	e.tenant = first
	if getMailbox(admin).Mailbox == nil {
		t.Error("the mailbox of another tenant was removed")
	}
}
