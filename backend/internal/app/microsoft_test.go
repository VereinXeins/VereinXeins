package app_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail/fakemicrosoft"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
)

const callback = "http://app.example/postfach/microsoft"

type microsoftEnv struct {
	*env
	fake    *fakemicrosoft.Server
	options app.Options
	mails   []string
	busy    bool
}

func newMicrosoftEnv(t *testing.T) *microsoftEnv {
	t.Helper()
	e := &microsoftEnv{}
	e.fake = &fakemicrosoft.Server{ClientID: "app", ClientSecret: "geheim", RedirectURI: callback, Deliver: func(from string, mime []byte) error {
		if e.busy {
			return errors.New("busy")
		}
		e.mails = append(e.mails, from+"\n"+string(mime))
		return nil
	}}
	srv := httptest.NewServer(e.fake.Handler())
	t.Cleanup(srv.Close)
	e.options = app.Options{SessionTTL: time.Hour, Mail: mail.Options{Key: mailKey, Microsoft: mail.MicrosoftOptions{
		ClientID: "app", ClientSecret: "geheim", PublicURL: "http://app.example/", Sandbox: srv.URL, SandboxLogin: srv.URL,
	}}}
	e.env = newEnvWith(t, e.options)
	return e
}

// signInAtMicrosoft does what the admin does in the browser and returns what the app gets back.
func signInAtMicrosoft(c *client, address string) api.ConnectMicrosoftRequest {
	c.env.t.Helper()
	var started api.MicrosoftLogin
	c.mustDo(http.StatusOK, "POST", "/t/mailbox/microsoft/login", nil, &started)
	browser := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := browser.PostForm(started.Url, url.Values{"mail": {address}, "name": {"TTV Musterhausen"}, "answer": {"accept"}})
	if err != nil {
		c.env.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	back, err := res.Location()
	if err != nil {
		body, _ := io.ReadAll(res.Body)
		c.env.t.Fatalf("no way back to the app: %v, %s", err, body)
	}
	if !strings.HasPrefix(back.String(), callback+"?") {
		c.env.t.Fatalf("wrong way back: %s", back)
	}
	return api.ConnectMicrosoftRequest{Code: back.Query().Get("code"), State: back.Query().Get("state")}
}

func connect(c *client, address string) api.Mailbox {
	c.env.t.Helper()
	var m api.Mailbox
	c.mustDo(http.StatusOK, "POST", "/t/mailbox/microsoft", signInAtMicrosoft(c, address), &m)
	return m
}

func TestMailboxIsConnectedWithMicrosoft(t *testing.T) {
	e := newMicrosoftEnv(t)
	admin := setupAdmin(t, e.env)
	if !getMailbox(admin).Microsoft {
		t.Fatal("the login at microsoft is not offered")
	}
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, "geheim"), nil)

	m := connect(admin, "info@example.org")
	if m.Kind != api.Microsoft || m.Version != 2 || m.SenderAddress != "info@example.org" || m.SenderName != "TTV Musterhausen" ||
		m.TestedAt != nil || m.LoginLost || m.Host != nil || m.Port != nil || m.Username != nil {
		t.Errorf("unexpected mailbox: %+v", m)
	}
	var tested api.Mailbox
	for range 2 {
		admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, &tested)
	}
	if tested.TestedAt == nil || tested.Version != 2 {
		t.Errorf("mailbox is not marked as tested: %+v", tested)
	}
	if len(e.mails) != 2 || !strings.HasPrefix(e.mails[0], "info@example.org\n") || !strings.Contains(e.mails[0], "To: <admin@example.org>") {
		t.Errorf("wrong mails: %q", e.mails)
	}

	var stored, log string
	ctx := context.Background()
	if err := e.owner.QueryRow(ctx, "SELECT encode(password, 'escape') FROM tenant_mailboxes").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if err := e.owner.QueryRow(ctx, "SELECT string_agg(summary || details::text, ' ') FROM audit_log WHERE action LIKE 'mailbox.%'").Scan(&log); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(stored, "refresh") || strings.Contains(log, "example.org") || auditCount(e.env, "mailbox.connected") != 1 {
		t.Errorf("stored %q, log %q", stored, log)
	}

	admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/mailbox", mailboxInput(2, ""))
	var back api.Mailbox
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(2, "geheim"), &back)
	if back.Kind != api.Smtp || back.Version != 3 {
		t.Errorf("the way with a password no longer works: %+v", back)
	}
}

func TestLostLoginAtMicrosoftIsNoticed(t *testing.T) {
	e := newMicrosoftEnv(t)
	admin := setupAdmin(t, e.env)
	connect(admin, "info@example.org")
	admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)

	e.busy = true
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/test", nil)
	if m := getMailbox(admin).Mailbox; m.LoginLost || m.TestedAt == nil {
		t.Errorf("a short outage must not lose the login: %+v", m)
	}
	e.busy = false

	e.fake.Revoke()
	for range 2 {
		admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/test", nil)
	}
	if m := getMailbox(admin).Mailbox; !m.LoginLost || m.TestedAt != nil || auditCount(e.env, "mailbox.login_lost") != 1 {
		t.Errorf("the lost login was not noticed once: %+v", m)
	}
	if m := connect(admin, "info@example.org"); m.LoginLost || m.Version != 2 {
		t.Errorf("the mailbox was not connected again: %+v", m)
	}
	admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)
}

func TestLoginAtMicrosoftBelongsToOneAdminAndTenant(t *testing.T) {
	e := newMicrosoftEnv(t)
	admin := setupAdmin(t, e.env)
	first := e.tenant
	berta, _ := signIn(admin, "berta", api.Contributor)
	carl, _ := signIn(admin, "carl", api.Admin)
	foreign := addTenant(e.env, "Fremd", adminID(admin), api.Admin)

	begun := signInAtMicrosoft(admin, "info@example.org")
	for _, refused := range []struct {
		c      *client
		tenant uuid.UUID
	}{{berta, first}, {carl, foreign}, {carl, uuid.New()}} {
		refused.c.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(refused.tenant, "mailbox/microsoft/login"), nil)
		refused.c.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(refused.tenant, "mailbox/microsoft"), begun)
	}
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "POST", "/t/mailbox/microsoft", begun)

	carl.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/microsoft", begun)
	admin.expectError(http.StatusBadRequest, "invalid", "POST", tenantPath(foreign, "mailbox/microsoft"), begun)
	moved := begun
	moved.State = strings.Replace(begun.State, first.String(), foreign.String(), 1)
	admin.expectError(http.StatusBadRequest, "invalid", "POST", tenantPath(foreign, "mailbox/microsoft"), moved)
	for _, state := range []string{"x", first.String() + ".", first.String() + ".AAAA", first.String() + ".%"} {
		admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/microsoft", api.ConnectMicrosoftRequest{Code: begun.Code, State: state})
	}
	other := signInAtMicrosoft(admin, "andere@example.org")
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/microsoft", api.ConnectMicrosoftRequest{Code: other.Code, State: begun.State})

	admin.mustDo(http.StatusOK, "POST", "/t/mailbox/microsoft", begun, nil)
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/microsoft", begun)
}

func TestConnectingRespectsWhatOthersSaved(t *testing.T) {
	e := newMicrosoftEnv(t)
	admin := setupAdmin(t, e.env)
	begun := signInAtMicrosoft(admin, "info@example.org")
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, "geheim"), nil)
	admin.expectError(http.StatusConflict, "outdated", "POST", "/t/mailbox/microsoft", begun)

	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/mailbox/microsoft", signInAtMicrosoft(admin, ""))
	if m := getMailbox(admin).Mailbox; m.Kind != api.Smtp || m.Version != 1 {
		t.Errorf("the mailbox was replaced: %+v", m)
	}
}

func TestMicrosoftIsOnlyOfferedIfTheAppIsRegistered(t *testing.T) {
	e := newMailEnv(t, "")
	admin := setupAdmin(t, e)
	if getMailbox(admin).Microsoft {
		t.Error("the login at microsoft is offered")
	}
	admin.expectError(http.StatusConflict, "conflict", "POST", "/t/mailbox/microsoft/login", nil)
	admin.expectError(http.StatusConflict, "conflict", "POST", "/t/mailbox/microsoft", api.ConnectMicrosoftRequest{Code: "a", State: "b"})
}

func TestLoginsAtMicrosoftAreRenewedInTime(t *testing.T) {
	e := newMicrosoftEnv(t)
	admin := setupAdmin(t, e.env)
	ctx := context.Background()
	password := func() (out string) {
		t.Helper()
		if err := e.owner.QueryRow(ctx, "SELECT encode(password, 'hex') FROM tenant_mailboxes").Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	work := func(done func() bool) {
		t.Helper()
		logger := slog.New(slog.NewTextHandler(io.Discard, nil))
		queue, err := jobs.New(e.app, logger)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := app.NewHTTPHandler(e.app, logger, queue, e.options); err != nil {
			t.Fatal(err)
		}
		if err := queue.Start(ctx); err != nil {
			t.Fatal(err)
		}
		defer func() { _ = queue.Stop(ctx) }()
		for deadline := time.Now().Add(15 * time.Second); !done(); time.Sleep(50 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("the job did not do its work")
			}
		}
	}
	age := func(days int) {
		t.Helper()
		if _, err := e.owner.Exec(ctx, "UPDATE tenant_mailboxes SET login_renewed_at = now() - make_interval(days => $1)", days); err != nil {
			t.Fatal(err)
		}
	}
	completed := func(n int) func() bool {
		return func() bool {
			var got int
			if err := e.owner.QueryRow(ctx, "SELECT count(*) FROM jobs.river_job WHERE state = 'completed' AND kind = 'mail.renew_logins'").Scan(&got); err != nil {
				t.Fatal(err)
			}
			return got >= n
		}
	}

	connect(admin, "info@example.org")
	before := password()
	age(20)
	work(completed(1))
	if password() != before {
		t.Error("a fresh login was renewed")
	}
	age(40)
	work(completed(2))
	if password() == before {
		t.Error("an old login was not renewed")
	}
	admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)

	age(40)
	e.fake.Revoke()
	work(completed(3))
	if m := getMailbox(admin).Mailbox; !m.LoginLost || m.TestedAt != nil || m.Version != 1 {
		t.Errorf("the job did not notice the lost login: %+v", m)
	}
}
