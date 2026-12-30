package mail

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/testsupport"
)

const invitation = "test.invitation"

type outboxEnv struct {
	*testing.T
	svc     *Service
	server  *fakeServer
	owner   *pgxpool.Pool
	tenant  uuid.UUID
	subject uuid.UUID
	// done lists members whose mail is no longer needed.
	done []uuid.UUID
}

// newOutbox prepares a club with a tested mailbox. Nobody works on its jobs, the tests call dispatch themselves.
func newOutbox(t *testing.T, opts Options) *outboxEnv {
	t.Helper()
	app, owner := testsupport.NewDatabase(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.New(app, logger)
	if err != nil {
		t.Fatal(err)
	}
	opts.Key = strings.Repeat("k", 48)
	svc, err := NewService(app, logger, queue, opts)
	if err != nil {
		t.Fatal(err)
	}
	e := &outboxEnv{T: t, svc: svc, server: &fakeServer{auth: "PLAIN"}, owner: owner, subject: uuid.New()}
	address, config := e.server.start(t)
	svc.sender, svc.pace = sender{tls: config, dialTo: address}, 0
	svc.WrittenBy(invitation, func(_ context.Context, _ *store.Queries, _, subject uuid.UUID, m store.Member) (*Letter, error) {
		if slices.Contains(e.done, m.ID) {
			return nil, nil
		}
		if m.LastName == "Fehler" {
			return nil, fmt.Errorf("no letter for this member")
		}
		return &Letter{Subject: "Einladung", Text: "Hallo " + m.FirstName}, nil
	})
	e.tenant = e.club("TTV Musterhausen")
	return e
}

func (e *outboxEnv) exec(sql string, args ...any) {
	e.Helper()
	if _, err := e.owner.Exec(context.Background(), sql, args...); err != nil {
		e.Fatal(err)
	}
}

func (e *outboxEnv) club(name string) uuid.UUID {
	e.Helper()
	id := uuid.New()
	e.exec("INSERT INTO tenants (id, name, kind) VALUES ($1, $2, 'club')", id, name)
	e.exec("INSERT INTO tenant_channels (tenant_id, channel, used, note, version) VALUES ($1, 'email', true, '', 2)", id)
	e.exec(`INSERT INTO tenant_mailboxes (tenant_id, host, port, username, password, sender_address, sender_name, tested_at, version)
		VALUES ($1, 'smtp.example.com', 587, 'verein', $2, 'info@verein.example', 'TTV', now(), 1)`, id, e.svc.box.seal(forMailbox, id, "geheim"))
	return id
}

func (e *outboxEnv) member(first string) uuid.UUID {
	e.Helper()
	id := uuid.New()
	e.exec("INSERT INTO members (id, tenant_id, first_name, last_name, email, target_groups) VALUES ($1, $2, $3, 'Muster', $4, '{hobby_player}')",
		id, e.tenant, first, strings.ToLower(first)+"@example.org")
	return id
}

func (e *outboxEnv) tx(fn func(q *store.Queries) error) {
	e.Helper()
	if err := database.InTenant(context.Background(), e.svc.pool, e.tenant, fn); err != nil {
		e.Fatal(err)
	}
}

func (e *outboxEnv) send(members ...uuid.UUID) {
	e.Helper()
	e.tx(func(q *store.Queries) error {
		return e.svc.Send(context.Background(), q, e.tenant, invitation, e.subject, members)
	})
}

// outcome lists status and reason of the mails in the order of the given members.
func (e *outboxEnv) outcome(members ...uuid.UUID) (out []string) {
	e.Helper()
	e.tx(func(q *store.Queries) error {
		mails, err := e.svc.Mails(context.Background(), q, e.tenant, e.subject)
		for _, member := range members {
			for _, m := range mails {
				if m.MemberID == member {
					text := m.Status
					if m.Reason != nil {
						text += " " + *m.Reason
					}
					out = append(out, text)
				}
			}
		}
		return err
	})
	return out
}

func (e *outboxEnv) dispatch(wantErr bool) {
	e.Helper()
	if err := e.svc.dispatch(context.Background(), e.tenant); (err != nil) != wantErr {
		e.Fatalf("dispatch: %v", err)
	}
}

func (e *outboxEnv) count(sql string, args ...any) (n int) {
	e.Helper()
	if err := e.owner.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		e.Fatal(err)
	}
	return n
}

func (e *outboxEnv) logged(action string) int {
	e.Helper()
	return e.count("SELECT count(*) FROM audit_log WHERE action = $1 AND tenant_id = $2", action, e.tenant)
}

func (e *outboxEnv) expect(got []string, want ...string) {
	e.Helper()
	if !slices.Equal(got, want) {
		e.Errorf("got %q, want %q", got, want)
	}
}

func TestEveryMemberGetsOneMail(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia, tom := e.member("Mia"), e.member("Tom")
	e.send(mia, tom)
	e.send(mia)
	e.dispatch(false)
	e.dispatch(false)
	e.expect(e.outcome(mia, tom), "sent", "sent")
	slices.Sort(e.server.delivered)
	e.expect(e.server.delivered, "mia@example.org", "tom@example.org")
	if !strings.Contains(e.server.data, "Auto-Submitted: auto-generated") {
		t.Errorf("absence notes would answer:\n%s", e.server.data)
	}
	if n := e.count("SELECT count(*) FROM jobs.river_job WHERE args ->> 'tenant' = $1", e.tenant.String()); n != 2 {
		t.Errorf("%d jobs, want one for each call", n)
	}
}

func TestMailsThatMakeNoSenseAreDropped(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	answered, left, noAddress, declined := e.member("Mia"), e.member("Tom"), e.member("Eva"), e.member("Ida")
	e.send(answered, left, noAddress, declined)
	e.done = []uuid.UUID{answered}
	e.exec("UPDATE members SET active = false WHERE id = $1", left)
	e.exec("UPDATE members SET email = NULL, email_allowed = false WHERE id = $1", noAddress)
	e.exec("UPDATE members SET email_allowed = false WHERE id = $1", declined)
	e.dispatch(false)
	e.expect(e.outcome(answered, left, noAddress, declined), "dropped not_needed", "dropped member_inactive", "dropped no_address", "dropped not_allowed")

	late := e.member("Uwe")
	e.exec("UPDATE tenant_channels SET used = false")
	e.send(late)
	e.dispatch(false)
	e.expect(e.outcome(late), "dropped channel_off")
	if len(e.server.delivered) != 0 {
		t.Errorf("mails went out to %q", e.server.delivered)
	}
}

func TestOnlyAccountsGetMailsDuringTheTest(t *testing.T) {
	e := newOutbox(t, Options{})
	mia, tom, eva := e.member("Mia"), e.member("Tom"), e.member("Eva")
	for name, active := range map[string]bool{"mia": true, "eva": false} {
		e.exec(`WITH u AS (INSERT INTO users (username, display_name, password_hash) VALUES ($1, 'X', 'x') RETURNING id)
			INSERT INTO memberships (tenant_id, user_id, role, admin, active) SELECT $2, id, 'admin', true, $3 FROM u`, name+"@example.org", e.tenant, active)
	}
	e.exec("UPDATE members SET email = 'Mia@Example.org' WHERE id = $1", mia)
	e.send(mia, tom, eva)
	e.dispatch(false)
	e.expect(e.outcome(mia, tom, eva), "sent", "dropped test_only", "dropped test_only")
}

func TestRefusedMailDoesNotStopTheOthers(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia, tom := e.member("Mia"), e.member("Tom")
	e.server.refuse = "RCPT TO:<mia"
	e.send(mia, tom)
	e.dispatch(false)
	e.expect(e.outcome(mia, tom), "failed refused", "sent")
	if e.logged("mail.failed") != 1 {
		t.Error("the failure is not in the log")
	}

	e.server.refuse = ""
	e.tx(func(q *store.Queries) error {
		mails, err := e.svc.Mails(context.Background(), q, e.tenant, e.subject)
		if err != nil {
			return err
		}
		var ids []uuid.UUID
		for _, m := range mails {
			ids = append(ids, m.ID)
		}
		n, err := e.svc.Repeat(context.Background(), q, e.tenant, e.subject, ids)
		if n != 1 {
			t.Errorf("%d mails are repeated, want only the failed one", n)
		}
		return err
	})
	e.dispatch(false)
	e.expect(e.outcome(mia, tom), "sent", "sent")
}

func TestMailThatCannotBeWrittenDoesNotStopTheOthers(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia, tom := e.member("Mia"), e.member("Tom")
	e.exec("UPDATE members SET last_name = 'Fehler' WHERE id = $1", mia)
	e.send(mia, tom)
	e.dispatch(true)
	e.expect(e.outcome(mia, tom), "waiting", "sent")
}

func TestOutageIsTriedAgainForADay(t *testing.T) {
	for name, refuse := range map[string]string{"no login possible": "AUTH", "mailbox may not send": "MAIL", "recipient has to wait": "RCPT"} {
		t.Run(name, func(t *testing.T) {
			e := newOutbox(t, Options{AllRecipients: true})
			mia := e.member("Mia")
			e.server.refuse, e.server.refusal = refuse, "451 4.7.1 later"
			e.send(mia)
			e.dispatch(true)
			e.expect(e.outcome(mia), "waiting")

			e.exec("UPDATE mail_messages SET waiting_since = now() - interval '23 hours', not_before = now()")
			e.dispatch(false)
			e.expect(e.outcome(mia), "failed too_late")
			if e.logged("mail.expired") != 1 || e.logged("mailbox.login_lost") != 0 {
				t.Error("wrong entries in the log")
			}
		})
	}
}

func TestWrongPasswordPausesTheClub(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia, tom := e.member("Mia"), e.member("Tom")
	e.exec("UPDATE tenant_mailboxes SET password = $1", e.svc.box.seal(forMailbox, e.tenant, "falsch"))
	e.send(mia, tom)
	e.dispatch(false)
	e.dispatch(false)
	e.expect(e.outcome(mia, tom), "waiting", "waiting")
	admin := access.Principal{TenantID: e.tenant, Admin: true, Grants: []access.Grant{{Department: "administration", Permissions: []string{PermManage}}}}
	admin.Username = "admin@example.org"
	state, err := e.svc.Mailbox(context.Background(), admin)
	if err != nil || !state.Mailbox.LoginLost || state.Mailbox.TestedAt != nil || e.logged("mailbox.login_lost") != 1 {
		t.Errorf("the pause is not visible once: %+v, %v", state.Mailbox, err)
	}

	e.exec("UPDATE mail_messages SET waiting_since = now() - interval '9 days'")
	e.exec("UPDATE tenant_mailboxes SET password = $1", e.svc.box.seal(forMailbox, e.tenant, "geheim"))
	before := e.count("SELECT count(*) FROM jobs.river_job")
	if m, err := e.svc.Test(context.Background(), admin); err != nil || m.LoginLost {
		t.Fatalf("test mail: %+v, %v", m, err)
	}
	if e.count("SELECT count(*) FROM jobs.river_job") != before+1 {
		t.Error("the waiting mails are not taken up again")
	}
	if n := e.count("SELECT count(*) FROM mail_messages WHERE waiting_since < now() - interval '1 hour'"); n != 0 {
		t.Error("the pause counts as time without success")
	}
	e.dispatch(false)
	e.expect(e.outcome(mia, tom), "sent", "sent")
}

func TestMailsWaitForATestedMailbox(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia := e.member("Mia")
	e.exec("UPDATE tenant_mailboxes SET tested_at = NULL")
	e.send(mia)
	e.dispatch(false)
	e.expect(e.outcome(mia), "waiting")
}

func TestMailInOtherHandsIsLeftAlone(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia := e.member("Mia")
	e.send(mia)
	e.tx(func(q *store.Queries) error {
		_, err := q.TakeMail(context.Background(), e.tenant)
		return err
	})
	e.dispatch(true)
	if len(e.server.delivered) != 0 {
		t.Error("a mail that somebody else is sending went out")
	}
	e.exec("UPDATE mail_messages SET not_before = now() - interval '1 second'")
	e.dispatch(false)
	e.expect(e.outcome(mia), "sent")
}

func TestMailsAreSentByTheQueue(t *testing.T) {
	e := newOutbox(t, Options{AllRecipients: true})
	mia := e.member("Mia")
	ctx := context.Background()
	if err := e.svc.queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = e.svc.queue.Stop(ctx) })
	e.send(mia)
	for deadline := time.Now().Add(15 * time.Second); e.outcome(mia)[0] != "sent"; time.Sleep(50 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("the mail is still %s", e.outcome(mia)[0])
		}
	}
}
