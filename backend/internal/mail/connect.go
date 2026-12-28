package mail

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// loginLifetime is how long someone may take at Microsoft, including the setup of a second factor.
const loginLifetime = time.Hour

// login travels through Microsoft and back, sealed for the tenant, so nothing has to be stored while someone signs in.
type login struct {
	User     int64
	Verifier string
	Expires  time.Time
	// Version of the mailbox that the new one replaces.
	Version int64
}

// StartMicrosoftLogin returns the address where the admin signs in with the account of the club.
func (s *Service) StartMicrosoftLogin(ctx context.Context, p access.Principal) (string, error) {
	if err := access.RequireAdmin(p); err != nil {
		return "", err
	}
	if s.microsoft == nil {
		return "", errNoMicrosoft
	}
	before, err := s.read(ctx, p)
	if err != nil {
		return "", err
	}
	l := login{User: p.ID, Verifier: rand.Text() + rand.Text(), Expires: time.Now().Add(loginLifetime)}
	if before != nil {
		l.Version = before.Version
	}
	raw, err := json.Marshal(l)
	if err != nil {
		return "", fmt.Errorf("marshal login: %w", err)
	}
	// The page that Microsoft leads back to reads the tenant from the front part.
	state := p.TenantID.String() + "." + base64.RawURLEncoding.EncodeToString(s.box.seal(forLogin, p.TenantID, string(raw)))
	challenge := sha256.Sum256([]byte(l.Verifier))
	return s.microsoft.loginURL(state, base64.RawURLEncoding.EncodeToString(challenge[:])), nil
}

// ConnectMicrosoft exchanges the code from Microsoft for a lasting login and makes the account the mailbox of the club.
func (s *Service) ConnectMicrosoft(ctx context.Context, p access.Principal, code, state string) (Mailbox, error) {
	if err := access.RequireAdmin(p); err != nil {
		return Mailbox{}, err
	}
	if s.microsoft == nil {
		return Mailbox{}, errNoMicrosoft
	}
	l, err := s.openLogin(p, state)
	if err != nil {
		return Mailbox{}, err
	}
	granted, err := s.microsoft.redeem(ctx, code, l.Verifier)
	if errors.Is(err, errLoginLost) {
		return Mailbox{}, errLoginExpired
	}
	if err != nil {
		return Mailbox{}, s.connectFailed(ctx, p, err)
	}
	who, err := s.microsoft.profile(ctx, granted.Access)
	if err != nil {
		return Mailbox{}, s.connectFailed(ctx, p, err)
	}
	if who.Mail == "" {
		return Mailbox{}, apperr.Invalid("Zu diesem Microsoft-Konto gehört kein Postfach. Bitte melde dich mit dem Konto an, von dem die Mails ausgehen sollen.")
	}
	if who.Name == "" {
		who.Name = who.Mail
	}

	var out Mailbox
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if _, err := q.LockTenant(ctx, p.TenantID); err != nil {
			return fmt.Errorf("lock tenant: %w", err)
		}
		before, err := find(ctx, q, p)
		if err != nil {
			return err
		}
		var version int64
		if before != nil {
			version = before.Version
		}
		if err := apperr.CheckVersion(version, l.Version); err != nil {
			return err
		}
		now := time.Now()
		saved, err := q.SaveMailbox(ctx, store.SaveMailboxParams{
			TenantID: p.TenantID, Kind: kindMicrosoft, Password: s.box.seal(forMailbox, p.TenantID, granted.Refresh),
			SenderAddress: who.Mail, SenderName: who.Name, LoginRenewedAt: &now, Version: version + 1,
		})
		if err != nil {
			return fmt.Errorf("save mailbox: %w", err)
		}
		out = withoutPassword(saved)
		return record(ctx, q, p, "mailbox.connected", "Postfach mit Microsoft verbunden", nil)
	})
	if err != nil {
		return Mailbox{}, err
	}
	return out, nil
}

func (s *Service) openLogin(p access.Principal, state string) (login, error) {
	tenant, sealed, _ := strings.Cut(state, ".")
	raw, err := base64.RawURLEncoding.DecodeString(sealed)
	if err != nil || tenant != p.TenantID.String() {
		return login{}, errLoginExpired
	}
	text, err := s.box.open(forLogin, p.TenantID, raw)
	if err != nil {
		return login{}, errLoginExpired
	}
	var l login
	if err := json.Unmarshal([]byte(text), &l); err != nil {
		return login{}, fmt.Errorf("unmarshal login: %w", err)
	}
	// Otherwise someone could make another admin connect a mailbox that is not the club's.
	if l.User != p.ID || time.Now().After(l.Expires) {
		return login{}, errLoginExpired
	}
	return l, nil
}

func (s *Service) connectFailed(ctx context.Context, p access.Principal, err error) error {
	s.logger.ErrorContext(ctx, "connecting a mailbox at microsoft failed", "error", err, "tenant", p.TenantID)
	return explainMicrosoft(err)
}

func (s *Service) deliverMicrosoft(ctx context.Context, p access.Principal, row store.TenantMailbox, m message) error {
	granted, err := s.renewLogin(ctx, p, row)
	if err != nil {
		return err
	}
	return s.microsoft.send(ctx, granted.Access, account{senderAddress: row.SenderAddress, senderName: row.SenderName}, m)
}

// renewLogin keeps the new refresh token, because each one only lasts for 90 days. That is no change by anyone
// and happens with every mail, so it leaves version and audit log alone. Losing the login does matter to the club.
func (s *Service) renewLogin(ctx context.Context, p access.Principal, row store.TenantMailbox) (tokens, error) {
	if s.microsoft == nil {
		return tokens{}, errSetup
	}
	refresh, err := s.box.open(forMailbox, p.TenantID, row.Password)
	if err != nil {
		return tokens{}, err
	}
	granted, err := s.microsoft.renew(ctx, refresh)
	lost := errors.Is(err, errLoginLost)
	if err != nil && !lost {
		return tokens{}, err
	}
	saveErr := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if !lost {
			return q.RenewMailboxLogin(ctx, store.RenewMailboxLoginParams{
				TenantID: p.TenantID, Version: row.Version, Password: s.box.seal(forMailbox, p.TenantID, granted.Refresh),
			})
		}
		n, err := q.LoseMailboxLogin(ctx, store.LoseMailboxLoginParams{TenantID: p.TenantID, Version: row.Version})
		if err != nil || n == 0 {
			return err
		}
		return record(ctx, q, access.Principal{TenantID: p.TenantID}, "mailbox.login_lost", "Microsoft nimmt die Anmeldung des Postfachs nicht mehr an", nil)
	})
	if saveErr != nil {
		return tokens{}, fmt.Errorf("save login: %w", saveErr)
	}
	return granted, err
}

const (
	renewAfter = 30 * 24 * time.Hour
	renewCheck = 24 * time.Hour
)

type renewLoginsArgs struct{}

func (renewLoginsArgs) Kind() string { return "mail.renew_logins" }

// RegisterJobs keeps logins at Microsoft alive in clubs that rarely send mails.
func (s *Service) RegisterJobs(queue *jobs.Queue) error {
	if err := jobs.Handle(queue, func(ctx context.Context, _ renewLoginsArgs) error { return s.renewLogins(ctx) }); err != nil {
		return err
	}
	if s.microsoft != nil {
		queue.Every(renewCheck, renewLoginsArgs{})
	}
	return nil
}

func (s *Service) renewLogins(ctx context.Context) error {
	if s.microsoft == nil {
		return nil
	}
	tenants, err := store.New(s.pool).ListTenants(ctx)
	if err != nil {
		return fmt.Errorf("list tenants: %w", err)
	}
	var failed []error
	for _, t := range tenants {
		if err := s.renewIfDue(ctx, t.Tenant.ID); err != nil {
			failed = append(failed, fmt.Errorf("tenant %s: %w", t.Tenant.ID, err))
		}
	}
	return errors.Join(failed...)
}

func (s *Service) renewIfDue(ctx context.Context, tenant uuid.UUID) error {
	p := access.Principal{TenantID: tenant}
	row, err := s.read(ctx, p)
	if err != nil || row == nil || row.LoginRenewedAt == nil || time.Since(*row.LoginRenewedAt) < renewAfter {
		return err
	}
	_, err = s.renewLogin(ctx, p, *row)
	if errors.Is(err, errLoginLost) {
		s.logger.WarnContext(ctx, "login at microsoft is lost", "error", err, "tenant", tenant)
		return nil
	}
	return err
}

var (
	errNoMicrosoft  = apperr.Conflict("Auf diesem Server lässt sich noch kein Postfach mit Microsoft verbinden. Bitte melde dich beim Betreiber der App.")
	errLoginExpired = apperr.Invalid("Die Anmeldung bei Microsoft ist abgelaufen oder gehört nicht zu dir. Bitte starte sie noch einmal.")
)

func explainMicrosoft(err error) error {
	switch {
	case errors.Is(err, errLoginLost), errors.Is(err, errDecrypt):
		return apperr.Invalid("Microsoft lässt die App nicht mehr in dieses Postfach, zum Beispiel weil jemand den Zugriff entzogen hat. Bitte verbinde das Postfach neu.")
	case errors.Is(err, errSetup):
		return apperr.Conflict("Microsoft nimmt die Anmeldung der App gerade nicht an. Bitte melde dich beim Betreiber der App.")
	case errors.Is(err, errUnreachable):
		return apperr.Invalid("Microsoft antwortet gerade nicht. Bitte versuche es in ein paar Minuten noch einmal.")
	case errors.Is(err, errRefused):
		return apperr.Invalid("Microsoft hat die Anfrage abgelehnt. Prüfe, ob du mit diesem Konto selbst Mails verschicken kannst.")
	}
	return err
}
