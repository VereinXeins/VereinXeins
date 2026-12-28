// Package mail sends mails from the mailbox of a club. The app has no mailbox of its own.
package mail

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Options struct {
	// Key encrypts the passwords of the mailboxes. Without it clubs cannot set one up.
	Key string
	// Sandbox is the address of a local test server that takes all mails instead of the real mail servers.
	Sandbox   string
	Microsoft MicrosoftOptions
}

type Service struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
	box    *box
	sender sender
	// microsoft is nil if the app is not registered there.
	microsoft *microsoft
}

func NewService(pool *pgxpool.Pool, logger *slog.Logger, opts Options) (*Service, error) {
	s := &Service{pool: pool, logger: logger, sender: sender{tls: &tls.Config{MinVersion: tls.VersionTLS12}, control: onlyPublic}}
	if opts.Sandbox != "" {
		s.sender = sender{sandbox: opts.Sandbox}
	}
	if opts.Key != "" {
		var err error
		if s.box, err = newBox(opts.Key); err != nil {
			return nil, err
		}
		s.microsoft = newMicrosoft(opts.Microsoft)
	}
	return s, nil
}

// Mailbox leaves out the password on purpose, so it cannot end up in an answer or a log.
type Mailbox struct {
	Kind                      string
	Host, Username            string
	Port                      int
	SenderAddress, SenderName string
	TestedAt                  *time.Time
	// LoginLost means that Microsoft no longer accepts the login.
	LoginLost bool
	Version   int64
}

const (
	kindSMTP      = "smtp"
	kindMicrosoft = "microsoft"
)

func withoutPassword(m store.TenantMailbox) Mailbox {
	out := Mailbox{
		Kind: m.Kind, SenderAddress: m.SenderAddress, SenderName: m.SenderName,
		TestedAt: m.TestedAt, LoginLost: m.Kind == kindMicrosoft && m.LoginRenewedAt == nil, Version: m.Version,
	}
	if m.Kind == kindSMTP {
		out.Host, out.Port, out.Username = *m.Host, int(*m.Port), *m.Username
	}
	return out
}

type State struct {
	// Available is false if the server has no key for passwords.
	Available bool
	// Microsoft is false if the app is not registered there.
	Microsoft bool
	Mailbox   *Mailbox
}

func (s *Service) Mailbox(ctx context.Context, p access.Principal) (State, error) {
	if err := access.RequireAdmin(p); err != nil {
		return State{}, err
	}
	state := State{Available: s.box != nil, Microsoft: s.microsoft != nil}
	row, err := s.read(ctx, p)
	if err != nil || row == nil {
		return state, err
	}
	mailbox := withoutPassword(*row)
	state.Mailbox = &mailbox
	return state, nil
}

func (s *Service) read(ctx context.Context, p access.Principal) (row *store.TenantMailbox, err error) {
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		row, err = find(ctx, q, p)
		return err
	})
	return row, err
}

func find(ctx context.Context, q *store.Queries, p access.Principal) (*store.TenantMailbox, error) {
	row, err := q.GetMailbox(ctx, p.TenantID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get mailbox: %w", err)
	}
	return &row, nil
}

type UpdateInput struct {
	Host, Username            string
	Port                      int
	SenderAddress, SenderName string
	// Password is empty if the saved one stays.
	Password string
	// Version is 0 for a new mailbox.
	Version int64
}

func (s *Service) Update(ctx context.Context, p access.Principal, in UpdateInput) (Mailbox, error) {
	if err := access.RequireAdmin(p); err != nil {
		return Mailbox{}, err
	}
	if s.box == nil {
		return Mailbox{}, errUnavailable
	}
	in.Host = strings.ToLower(in.Host)
	for _, field := range []*string{&in.Username, &in.SenderAddress, &in.SenderName} {
		*field = strings.TrimSpace(*field)
	}
	if in.Username == "" || in.SenderName == "" {
		return Mailbox{}, apperr.Invalid("Bitte Benutzername und Absendernamen angeben.")
	}
	if strings.ContainsAny(in.Username+in.SenderAddress+in.SenderName+in.Password, "\r\n") {
		return Mailbox{}, apperr.Invalid("Zeilenumbrüche sind hier nicht erlaubt.")
	}

	var out Mailbox
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		// A new mailbox has no row of its own to lock.
		if _, err := q.LockTenant(ctx, p.TenantID); err != nil {
			return fmt.Errorf("lock tenant: %w", err)
		}
		before, err := find(ctx, q, p)
		if err != nil {
			return err
		}
		if before == nil {
			before = &store.TenantMailbox{}
		}
		old := withoutPassword(*before)
		changed := changedFields(old, in)
		if len(changed) == 0 {
			out = old
			return nil
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}
		password := before.Password
		if in.Password != "" {
			password = s.box.seal(forMailbox, p.TenantID, in.Password)
		} else if old.Host != in.Host || old.Port != in.Port || old.Username != in.Username {
			// Otherwise the saved password could be sent to a server of somebody else.
			return apperr.Invalid("Bitte gib das Passwort neu ein. Das ist nötig, sobald sich Server, Port oder Benutzername ändern.")
		}
		port := int32(in.Port)
		saved, err := q.SaveMailbox(ctx, store.SaveMailboxParams{
			TenantID: p.TenantID, Kind: kindSMTP, Host: &in.Host, Port: &port, Username: &in.Username, Password: password,
			SenderAddress: in.SenderAddress, SenderName: in.SenderName, Version: before.Version + 1,
		})
		if err != nil {
			return fmt.Errorf("save mailbox: %w", err)
		}
		out = withoutPassword(saved)
		summary := "Postfach geändert"
		if before.Version == 0 {
			summary = "Postfach eingerichtet"
		}
		// Addresses can name people, and entries can never be deleted.
		return record(ctx, q, p, "mailbox.updated", summary, map[string]any{"changedFields": changed})
	})
	if err != nil {
		return Mailbox{}, err
	}
	return out, nil
}

func changedFields(before Mailbox, in UpdateInput) []string {
	var out []string
	for _, f := range []struct {
		name string
		same bool
	}{
		{"host", before.Host == in.Host},
		{"port", before.Port == in.Port},
		{"username", before.Username == in.Username},
		{"password", in.Password == ""},
		{"senderAddress", before.SenderAddress == in.SenderAddress},
		{"senderName", before.SenderName == in.SenderName},
	} {
		if !f.same {
			out = append(out, f.name)
		}
	}
	return out
}

func (s *Service) Delete(ctx context.Context, p access.Principal) error {
	if err := access.RequireAdmin(p); err != nil {
		return err
	}
	return database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		n, err := q.DeleteMailbox(ctx, p.TenantID)
		if err != nil {
			return fmt.Errorf("delete mailbox: %w", err)
		}
		if n == 0 {
			return errNoMailbox
		}
		return record(ctx, q, p, "mailbox.deleted", "Postfach entfernt", nil)
	})
}

// Test sends a mail to the signed-in admin. Only a mailbox that passed may be used for mails to members.
func (s *Service) Test(ctx context.Context, p access.Principal) (Mailbox, error) {
	if err := access.RequireAdmin(p); err != nil {
		return Mailbox{}, err
	}
	if s.box == nil {
		return Mailbox{}, errUnavailable
	}
	// Accounts from before addresses became mandatory keep their old name.
	if !strings.Contains(p.Username, "@") {
		return Mailbox{}, apperr.Invalid("Die Testmail geht an deinen Anmeldenamen, und der ist keine E-Mail-Adresse. Bitte lass die Testmail von einem anderen Admin senden.")
	}
	row, err := s.read(ctx, p)
	if err != nil {
		return Mailbox{}, err
	}
	if row == nil {
		return Mailbox{}, errNoMailbox
	}
	err = s.deliver(ctx, p, *row, message{
		to:      p.Username,
		subject: "Testmail von VereinXeins",
		text: "Hallo,\n\ndas ist eine Testmail aus der App VereinXeins. Kommt sie an, ist das Postfach eures Vereins richtig eingerichtet.\n\n" +
			"Du musst nichts weiter tun.\n",
	})
	if err != nil {
		s.logger.WarnContext(ctx, "test mail failed", "error", err, "tenant", p.TenantID)
		return Mailbox{}, explain(err, row.Kind)
	}

	var out Mailbox
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		tested, err := q.MarkMailboxTested(ctx, store.MarkMailboxTestedParams{TenantID: p.TenantID, Version: row.Version})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.Conflict("Das Postfach wurde während des Tests geändert. Bitte sende die Testmail noch einmal.")
		}
		if err != nil {
			return fmt.Errorf("mark mailbox tested: %w", err)
		}
		out = withoutPassword(tested)
		return record(ctx, q, p, "mailbox.tested", "Testmail an den Mailserver übergeben", nil)
	})
	return out, err
}

// deliver must be called outside of a transaction, so a slow mail server does not hold a database connection.
func (s *Service) deliver(ctx context.Context, p access.Principal, row store.TenantMailbox, m message) error {
	if row.Kind == kindMicrosoft {
		return s.deliverMicrosoft(ctx, p, row, m)
	}
	password, err := s.box.open(forMailbox, p.TenantID, row.Password)
	if err != nil {
		return err
	}
	return s.sender.send(ctx, account{
		host: *row.Host, port: int(*row.Port), username: *row.Username, password: password, senderAddress: row.SenderAddress, senderName: row.SenderName,
	}, m)
}

func record(ctx context.Context, q *store.Queries, p access.Principal, action, summary string, details map[string]any) error {
	return audit.Record(ctx, q, p, audit.Entry{Action: action, EntityType: "mailbox", EntityID: p.TenantID.String(), Summary: summary, Details: details})
}

var (
	errNoMailbox   = apperr.NotFound("Für diesen Verein ist kein Postfach eingerichtet.")
	errUnavailable = apperr.Conflict("Auf diesem Server lassen sich noch keine Postfächer einrichten. Bitte melde dich beim Betreiber der App.")
)

func explain(err error, kind string) error {
	if kind == kindMicrosoft {
		return explainMicrosoft(err)
	}
	switch {
	case errors.Is(err, errDecrypt):
		return apperr.Invalid("Das gespeicherte Passwort lässt sich nicht mehr lesen. Bitte gib es neu ein.")
	case errors.Is(err, errLogin):
		return apperr.Invalid("Der Mailserver hat die Anmeldung abgelehnt. Prüfe Benutzername und Passwort. Manche Anbieter verlangen, den Zugang für Programme (SMTP) erst freizuschalten oder ein eigenes App-Passwort zu erzeugen.")
	case errors.Is(err, errInsecure):
		return apperr.Invalid("Zum Mailserver kam keine sichere Verbindung zustande. Prüfe Server und Port, oft hilft der andere Port.")
	case errors.Is(err, errUnreachable):
		return apperr.Invalid("Der Mailserver ist nicht erreichbar. Prüfe Server und Port.")
	case errors.Is(err, errRefused):
		return apperr.Invalid("Der Mailserver hat die Testmail abgelehnt. Prüfe, ob das Postfach mit dieser Absenderadresse senden darf.")
	}
	return err
}
