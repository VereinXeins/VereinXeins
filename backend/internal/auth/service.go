package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/clientip"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const (
	maxFailuresPerUsernameAndIP = 8
	maxFailuresPerIP            = 30
	// High enough that a stranger cannot keep someone locked out with a few requests,
	// low enough to stop guessing from many addresses.
	maxFailuresPerUsername = 100
	failureWindow          = 15 * time.Minute

	temporaryPasswordTTL = 7 * 24 * time.Hour
	// Sessions in use note that at most this often, so reading does not write on every request.
	sessionTouchInterval = time.Hour
)

type Options struct {
	SessionTTL time.Duration
	// SessionIdleTTL ends a session that was not used for this long; zero keeps it until SessionTTL.
	SessionIdleTTL time.Duration
	Logger         *slog.Logger
	// SetupCode protects the first-time setup of a public server; empty means anyone may complete it.
	SetupCode string
	// Catalog holds the permissions the first tenant starts with.
	Catalog access.Catalog
}

var (
	errSetupDone        = apperr.Conflict("Die Ersteinrichtung ist bereits abgeschlossen.")
	errWrongCredentials = apperr.New(apperr.CodeUnauthenticated, "Anmeldename oder Passwort ist falsch.")
)

type Service struct {
	pool      *pgxpool.Pool
	opts      Options
	dummyHash string
}

func NewService(pool *pgxpool.Pool, opts Options) (*Service, error) {
	dummy, err := HashPassword(context.Background(), "timing-equalizer")
	if err != nil {
		return nil, err
	}
	if opts.Logger == nil {
		opts.Logger = slog.New(slog.DiscardHandler)
	}
	return &Service{pool: pool, opts: opts, dummyHash: dummy}, nil
}

type Client struct {
	IP        string
	UserAgent string
}

type Session struct {
	Token     string
	ExpiresAt time.Time
}

func NormalizeUsername(username string) string {
	return strings.ToLower(strings.TrimSpace(username))
}

func (s *Service) SetupRequired(ctx context.Context) (bool, error) {
	n, err := store.New(s.pool).CountUsers(ctx)
	if err != nil {
		return false, fmt.Errorf("count users: %w", err)
	}
	return n == 0, nil
}

func (s *Service) SetupCodeRequired() bool { return s.opts.SetupCode != "" }

type SetupInput struct {
	Code        string
	TenantName  string
	TenantKind  string
	Username    string
	DisplayName string
	Password    string
}

func (s *Service) Setup(ctx context.Context, in SetupInput, client Client) (access.Account, Session, error) {
	// Checked again under the lock below; here it keeps finished servers from hashing for anonymous callers.
	required, err := s.SetupRequired(ctx)
	if err != nil {
		return access.Account{}, Session{}, err
	}
	if !required {
		return access.Account{}, Session{}, errSetupDone
	}
	if s.SetupCodeRequired() && subtle.ConstantTimeCompare([]byte(strings.TrimSpace(in.Code)), []byte(s.opts.SetupCode)) != 1 {
		return access.Account{}, Session{}, apperr.Forbidden("Der Einrichtungscode stimmt nicht.")
	}
	tenantName := strings.TrimSpace(in.TenantName)
	if tenantName == "" {
		return access.Account{}, Session{}, apperr.Invalid("Bitte einen Namen für den Verein angeben.")
	}
	hash, err := HashPassword(ctx, in.Password)
	if err != nil {
		return access.Account{}, Session{}, err
	}

	tenantID, err := uuid.NewV7()
	if err != nil {
		return access.Account{}, Session{}, fmt.Errorf("generate tenant id: %w", err)
	}

	var account access.Account
	var session Session
	err = database.InTenant(ctx, s.pool, tenantID, func(q *store.Queries) error {
		if err := q.LockAccounts(ctx); err != nil {
			return fmt.Errorf("lock accounts: %w", err)
		}
		n, err := q.CountUsers(ctx)
		if err != nil {
			return fmt.Errorf("count users: %w", err)
		}
		if n > 0 {
			return errSetupDone
		}

		user, err := q.CreateUser(ctx, store.CreateUserParams{
			Username:     NormalizeUsername(in.Username),
			DisplayName:  strings.TrimSpace(in.DisplayName),
			PasswordHash: hash,
			Operator:     true,
		})
		if err != nil {
			return fmt.Errorf("create admin: %w", err)
		}
		tenant, err := q.CreateTenant(ctx, store.CreateTenantParams{ID: tenantID, Name: tenantName, Kind: in.TenantKind})
		if err != nil {
			return fmt.Errorf("create tenant: %w", err)
		}
		administration, err := departments.CreateStandard(ctx, q, tenant.ID, s.opts.Catalog)
		if err != nil {
			return err
		}
		if err := q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: tenant.ID, UserID: user.ID, Role: string(access.RoleAdmin), Departments: []string{string(administration)}}); err != nil {
			return fmt.Errorf("create membership: %w", err)
		}
		if err := departments.Assign(ctx, q, tenant.ID, user.ID, administration); err != nil {
			return err
		}
		if account, err = access.LoadAccount(ctx, q, user); err != nil {
			return err
		}
		principal, err := account.In(tenant.ID)
		if err != nil {
			return err
		}

		if session, err = s.startSession(ctx, q, user.ID, client); err != nil {
			return err
		}
		return audit.Record(ctx, q, principal, audit.Entry{
			Action:     "setup.completed",
			EntityType: "user",
			EntityID:   audit.ID(user.ID),
			Summary:    "Ersteinrichtung: Admin-Konto angelegt",
		})
	})
	return account, session, err
}

func (s *Service) Login(ctx context.Context, username, password string, client Client) (access.Account, Session, error) {
	username = NormalizeUsername(username)
	q := store.New(s.pool)

	attempt, err := s.reserveAttempt(ctx, username, client.IP)
	if err != nil {
		return access.Account{}, Session{}, err
	}

	user, err := q.GetUserByUsername(ctx, username)
	found := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return access.Account{}, Session{}, fmt.Errorf("get user: %w", err)
	}

	hash := s.dummyHash
	if found {
		hash = user.PasswordHash
	}
	ok, err := VerifyPassword(ctx, hash, password)
	if err != nil {
		return access.Account{}, Session{}, fmt.Errorf("verify password: %w", err)
	}
	if !found || !ok || !user.Active {
		s.logSignIn(ctx, "sign-in failed", user.ID, client)
		return access.Account{}, Session{}, errWrongCredentials
	}
	if user.MustChangePassword && time.Since(user.PasswordSetAt) > temporaryPasswordTTL {
		s.logSignIn(ctx, "sign-in with expired temporary password", user.ID, client)
		return access.Account{}, Session{}, apperr.Forbidden("Dein vorläufiges Passwort ist abgelaufen. Bitte lass dir ein neues geben.")
	}

	var account access.Account
	var session Session
	err = database.InTx(ctx, s.pool, func(q *store.Queries) error {
		current, unchanged, err := lockUnchanged(ctx, q, user)
		if err != nil {
			return err
		}
		if !unchanged {
			return errWrongCredentials
		}
		if account, err = access.LoadAccount(ctx, q, current); err != nil {
			return err
		}
		if !account.CanSignIn() {
			return apperr.Forbidden("Dein Konto gehört zurzeit zu keinem aktiven Verein.")
		}
		if err := q.ClearLoginFailures(ctx, store.ClearLoginFailuresParams{Username: username, UpToID: attempt}); err != nil {
			return fmt.Errorf("clear login failures: %w", err)
		}
		if err := q.DeleteExpiredSessions(ctx); err != nil {
			return fmt.Errorf("prune sessions: %w", err)
		}
		if err := q.TouchUserLogin(ctx, user.ID); err != nil {
			return fmt.Errorf("touch login: %w", err)
		}
		session, err = s.startSession(ctx, q, user.ID, client)
		return err
	})
	if err != nil {
		return access.Account{}, Session{}, err
	}
	s.logSignIn(ctx, "signed in", user.ID, client)
	return account, session, nil
}

// logSignIn leaves a trace of sign-ins outside the database. The name that was typed stays out of the log,
// because people type passwords into that field. userID is zero for unknown names.
func (s *Service) logSignIn(ctx context.Context, msg string, userID int64, client Client) {
	s.opts.Logger.InfoContext(ctx, msg, "user_id", userID, "ip", client.IP)
}

// reserveAttempt counts an attempt as failed before the password is checked; a successful check clears it again.
// Counting afterwards would let parallel requests all pass the limit. A success clears attempts only up to
// the returned id, so later ones that are still being checked keep counting.
func (s *Service) reserveAttempt(ctx context.Context, username, ip string) (int64, error) {
	var id int64
	ip = clientip.LimitKey(ip)
	since := time.Now().Add(-failureWindow)
	err := database.InTx(ctx, s.pool, func(q *store.Queries) error {
		if err := q.LockLoginFailures(ctx); err != nil {
			return fmt.Errorf("lock login failures: %w", err)
		}
		if err := q.DeleteLoginFailuresBefore(ctx, since); err != nil {
			return fmt.Errorf("prune login failures: %w", err)
		}
		failures, err := q.CountRecentLoginFailures(ctx, store.CountRecentLoginFailuresParams{Username: username, Ip: ip, Since: since})
		if err != nil {
			return fmt.Errorf("count login failures: %w", err)
		}
		if failures.ByUsernameAndIp >= maxFailuresPerUsernameAndIP || failures.ByIp >= maxFailuresPerIP || failures.ByUsername >= maxFailuresPerUsername {
			s.opts.Logger.WarnContext(ctx, "sign-in blocked after too many failures", "ip", ip,
				"by_username_and_ip", failures.ByUsernameAndIp, "by_ip", failures.ByIp, "by_username", failures.ByUsername)
			return apperr.New(apperr.CodeRateLimited, "Zu viele fehlgeschlagene Anmeldungen. Bitte warte 15 Minuten.")
		}
		if id, err = q.RecordLoginFailure(ctx, store.RecordLoginFailureParams{Username: username, Ip: ip}); err != nil {
			return fmt.Errorf("record login attempt: %w", err)
		}
		return nil
	})
	return id, err
}

// lockUnchanged locks the account, returns its current state and reports whether it is still active with the password that was verified.
// A reset or deactivation may have finished while the password was being hashed.
func lockUnchanged(ctx context.Context, q *store.Queries, verified store.User) (store.User, bool, error) {
	current, err := q.LockUser(ctx, verified.ID)
	if err != nil {
		return store.User{}, false, fmt.Errorf("lock user: %w", err)
	}
	return current, current.Active && current.PasswordHash == verified.PasswordHash, nil
}

func (s *Service) Logout(ctx context.Context, token string) error {
	if err := store.New(s.pool).DeleteSession(ctx, hashToken(token)); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

func (s *Service) Authenticate(ctx context.Context, token string) (access.Account, error) {
	q := store.New(s.pool)
	row, err := q.GetSessionUser(ctx, hashToken(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return access.Account{}, apperr.Unauthenticated()
	}
	if err != nil {
		return access.Account{}, fmt.Errorf("get session: %w", err)
	}
	idle := time.Since(row.LastSeenAt)
	if s.opts.SessionIdleTTL > 0 && idle > s.opts.SessionIdleTTL {
		return access.Account{}, apperr.Unauthenticated()
	}
	account, err := access.LoadAccount(ctx, q, row.User)
	if err != nil {
		return access.Account{}, err
	}
	if !account.CanSignIn() {
		return access.Account{}, apperr.Unauthenticated()
	}
	if idle > sessionTouchInterval {
		if err := q.TouchSession(ctx, hashToken(token)); err != nil {
			return access.Account{}, fmt.Errorf("touch session: %w", err)
		}
	}
	return account, nil
}

func (s *Service) ChangePassword(ctx context.Context, a access.Account, client Client, currentToken, currentPassword, newPassword string) error {
	if currentPassword == newPassword {
		return apperr.Invalid("Das neue Passwort muss sich vom bisherigen unterscheiden.")
	}
	user, err := store.New(s.pool).GetUserByID(ctx, a.ID)
	if err != nil {
		return fmt.Errorf("get user: %w", err)
	}
	attempt, err := s.reserveAttempt(ctx, user.Username, client.IP)
	if err != nil {
		return err
	}
	ok, err := VerifyPassword(ctx, user.PasswordHash, currentPassword)
	if err != nil {
		return fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		return apperr.Invalid("Das bisherige Passwort stimmt nicht.")
	}
	hash, err := HashPassword(ctx, newPassword)
	if err != nil {
		return err
	}

	return database.InTx(ctx, s.pool, func(q *store.Queries) error {
		_, unchanged, err := lockUnchanged(ctx, q, user)
		if err != nil {
			return err
		}
		if !unchanged {
			return apperr.Unauthenticated()
		}
		if err := q.ClearLoginFailures(ctx, store.ClearLoginFailuresParams{Username: user.Username, UpToID: attempt}); err != nil {
			return fmt.Errorf("clear login failures: %w", err)
		}
		if err := q.SetUserPassword(ctx, store.SetUserPasswordParams{ID: a.ID, PasswordHash: hash, MustChangePassword: false}); err != nil {
			return fmt.Errorf("set password: %w", err)
		}
		if err := q.DeleteOtherUserSessions(ctx, store.DeleteOtherUserSessionsParams{UserID: a.ID, TokenHash: hashToken(currentToken)}); err != nil {
			return fmt.Errorf("end other sessions: %w", err)
		}
		return recordOwnChange(ctx, q, a, "user.password_changed", "Eigenes Passwort geändert")
	})
}

func (s *Service) startSession(ctx context.Context, q *store.Queries, userID int64, client Client) (Session, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return Session{}, fmt.Errorf("generate session token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	expires := time.Now().Add(s.opts.SessionTTL)

	err := q.CreateSession(ctx, store.CreateSessionParams{
		TokenHash: hashToken(token),
		UserID:    userID,
		ExpiresAt: expires,
		UserAgent: truncate(client.UserAgent, 300),
		Ip:        client.IP,
	})
	if err != nil {
		return Session{}, fmt.Errorf("create session: %w", err)
	}
	return Session{Token: token, ExpiresAt: expires}, nil
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return strings.ToValidUTF8(s, "")
	}
	return strings.ToValidUTF8(s[:n], "")
}
