package users

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// User is an account as seen from one tenant: Role, Active and AreaIDs describe its membership there.
type User struct {
	ID          int64
	Username    string
	DisplayName string
	Role        access.Role
	Active      bool
	// Shared accounts belong to another tenant as well or are operators. An admin of one tenant must not
	// be able to take them over, so only operators change their name and password.
	Shared             bool
	MustChangePassword bool
	AreaIDs            []int64
	CreatedAt          time.Time
	LastLoginAt        *time.Time
}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

func (s *Service) List(ctx context.Context, p access.Principal) ([]User, error) {
	if err := access.RequireAdmin(p); err != nil {
		return nil, err
	}
	var rows []store.ListMembersRow
	var links []store.ListAllUserAreasRow
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		if rows, err = q.ListMembers(ctx, p.TenantID); err != nil {
			return fmt.Errorf("list members: %w", err)
		}
		if links, err = q.ListAllUserAreas(ctx, p.TenantID); err != nil {
			return fmt.Errorf("list user areas: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	areasByUser := map[int64][]int64{}
	for _, l := range links {
		areasByUser[l.UserID] = append(areasByUser[l.UserID], l.AreaID)
	}

	out := make([]User, 0, len(rows))
	for _, r := range rows {
		out = append(out, fromRow(store.GetMemberRow(r), areasByUser[r.User.ID]))
	}
	return out, nil
}

type CreateInput struct {
	Username    string
	DisplayName string
	Role        access.Role
	AreaIDs     []int64
}

// Create adds a person to the tenant. If the login name already has an account, that account becomes a member and
// keeps its name and password; the returned password is then empty.
func (s *Service) Create(ctx context.Context, p access.Principal, in CreateInput) (User, string, error) {
	if err := access.RequireAdmin(p); err != nil {
		return User{}, "", err
	}
	displayName := strings.TrimSpace(in.DisplayName)
	if displayName == "" {
		return User{}, "", apperr.Invalid("Bitte einen Namen angeben.")
	}
	if !in.Role.Valid() {
		return User{}, "", apperr.Invalid("Unbekannte Rolle.")
	}
	tempPassword, hash, err := newTemporaryPassword(ctx)
	if err != nil {
		return User{}, "", err
	}

	var user User
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := q.LockAccounts(ctx); err != nil {
			return fmt.Errorf("lock accounts: %w", err)
		}
		areaIDs, err := validAreaIDs(ctx, q, p, in.AreaIDs)
		if err != nil {
			return err
		}
		account, err := q.GetUserByUsername(ctx, auth.NormalizeUsername(in.Username))
		exists := err == nil
		if errors.Is(err, pgx.ErrNoRows) {
			account, err = q.CreateUser(ctx, store.CreateUserParams{
				Username:           auth.NormalizeUsername(in.Username),
				DisplayName:        displayName,
				PasswordHash:       hash,
				Role:               string(in.Role),
				MustChangePassword: true,
			})
		}
		if err != nil {
			return fmt.Errorf("find or create account: %w", err)
		}
		err = q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: p.TenantID, UserID: account.ID, Role: string(in.Role)})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Diese Person hat hier bereits ein Konto.")
		}
		if err != nil {
			return fmt.Errorf("create membership: %w", err)
		}
		if err := syncLegacyAccount(ctx, q, account.ID, in.Role); err != nil {
			return err
		}
		if err := setAreas(ctx, q, p, account.ID, areaIDs); err != nil {
			return err
		}
		summary := "Konto angelegt"
		if exists {
			tempPassword = ""
			summary = "Bestehendes Konto aufgenommen"
		}
		member, err := getMember(ctx, q, p, account.ID)
		if err != nil {
			return err
		}
		user = fromRow(member, areaIDs)
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "user.created",
			EntityType: "user",
			EntityID:   audit.ID(account.ID),
			Summary:    summary,
			Details:    map[string]any{"role": in.Role, "areaIds": areaIDs, "existingAccount": exists},
		})
	})
	if err != nil {
		return User{}, "", err
	}
	return user, tempPassword, nil
}

type UpdateInput struct {
	DisplayName string
	Role        access.Role
	Active      bool
	AreaIDs     []int64
}

func (s *Service) Update(ctx context.Context, p access.Principal, id int64, in UpdateInput) (User, error) {
	if err := access.RequireAdmin(p); err != nil {
		return User{}, err
	}
	displayName := strings.TrimSpace(in.DisplayName)
	if displayName == "" {
		return User{}, apperr.Invalid("Bitte einen Namen angeben.")
	}
	if !in.Role.Valid() {
		return User{}, apperr.Invalid("Unbekannte Rolle.")
	}
	if id == p.ID && !in.Active {
		return User{}, apperr.Invalid("Du kannst dein eigenes Konto nicht deaktivieren.")
	}

	var user User
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := q.LockAccounts(ctx); err != nil {
			return fmt.Errorf("lock accounts: %w", err)
		}
		before, err := getMember(ctx, q, p, id)
		if err != nil {
			return err
		}
		beforeAreas, err := q.ListUserAreaIDs(ctx, store.ListUserAreaIDsParams{TenantID: p.TenantID, UserID: id})
		if err != nil {
			return fmt.Errorf("list user areas: %w", err)
		}
		areaIDs, err := validAreaIDs(ctx, q, p, in.AreaIDs)
		if err != nil {
			return err
		}
		renamed := before.User.DisplayName != displayName
		if renamed {
			if err := requireControl(p, before); err != nil {
				return err
			}
		}

		losesAdmin := before.MemberRole == string(access.RoleAdmin) && before.MemberActive &&
			(in.Role != access.RoleAdmin || !in.Active)
		if losesAdmin {
			admins, err := q.CountActiveAdmins(ctx, p.TenantID)
			if err != nil {
				return fmt.Errorf("count admins: %w", err)
			}
			if admins <= 1 {
				return apperr.Conflict("Es muss mindestens ein aktives Admin-Konto geben.")
			}
		}

		if renamed {
			if err := q.SetUserDisplayName(ctx, store.SetUserDisplayNameParams{ID: id, DisplayName: displayName}); err != nil {
				return fmt.Errorf("set display name: %w", err)
			}
		}
		err = q.UpdateMembership(ctx, store.UpdateMembershipParams{TenantID: p.TenantID, UserID: id, Role: string(in.Role), Active: in.Active})
		if err != nil {
			return fmt.Errorf("update membership: %w", err)
		}
		if err := syncLegacyAccount(ctx, q, id, in.Role); err != nil {
			return err
		}
		if !in.Active {
			if err := q.DeleteSessionsWithoutAccess(ctx, id); err != nil {
				return fmt.Errorf("end sessions: %w", err)
			}
			if err := areas.RemoveFromOffices(ctx, q, p, id); err != nil {
				return err
			}
		}
		after, err := getMember(ctx, q, p, id)
		if err != nil {
			return err
		}
		user = fromRow(after, areaIDs)
		if !renamed && before.MemberRole == after.MemberRole && before.MemberActive == after.MemberActive && slices.Equal(beforeAreas, areaIDs) {
			return nil
		}
		if err := setAreas(ctx, q, p, id, areaIDs); err != nil {
			return err
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "user.updated",
			EntityType: "user",
			EntityID:   audit.ID(id),
			Summary:    "Konto geändert",
			Details: map[string]any{
				"nameChanged": renamed,
				"before":      map[string]any{"role": before.MemberRole, "active": before.MemberActive, "areaIds": nonNil(beforeAreas)},
				"after":       map[string]any{"role": after.MemberRole, "active": after.MemberActive, "areaIds": areaIDs},
			},
		})
	})
	return user, err
}

func (s *Service) ResetPassword(ctx context.Context, p access.Principal, id int64) (User, string, error) {
	if err := access.RequireAdmin(p); err != nil {
		return User{}, "", err
	}
	tempPassword, hash, err := newTemporaryPassword(ctx)
	if err != nil {
		return User{}, "", err
	}

	var user User
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := q.LockAccounts(ctx); err != nil {
			return fmt.Errorf("lock accounts: %w", err)
		}
		row, err := getMember(ctx, q, p, id)
		if err != nil {
			return err
		}
		if err := requireControl(p, row); err != nil {
			return err
		}
		if err := q.SetUserPassword(ctx, store.SetUserPasswordParams{ID: id, PasswordHash: hash, MustChangePassword: true}); err != nil {
			return fmt.Errorf("set password: %w", err)
		}
		if err := q.DeleteUserSessions(ctx, id); err != nil {
			return fmt.Errorf("end sessions: %w", err)
		}
		areaIDs, err := q.ListUserAreaIDs(ctx, store.ListUserAreaIDsParams{TenantID: p.TenantID, UserID: id})
		if err != nil {
			return fmt.Errorf("list user areas: %w", err)
		}
		row.User.MustChangePassword = true
		user = fromRow(row, areaIDs)
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "user.password_reset",
			EntityType: "user",
			EntityID:   audit.ID(id),
			Summary:    "Passwort zurückgesetzt",
		})
	})
	if err != nil {
		return User{}, "", err
	}
	return user, tempPassword, nil
}

func newTemporaryPassword(ctx context.Context) (plain, hash string, err error) {
	plain, err = auth.GenerateTemporaryPassword()
	if err != nil {
		return "", "", err
	}
	hash, err = auth.HashPassword(ctx, plain)
	return plain, hash, err
}

// syncLegacyAccount keeps the account columns that the release before tenants reads, in case it has to be restarted.
func syncLegacyAccount(ctx context.Context, q *store.Queries, id int64, role access.Role) error {
	if err := q.SyncLegacyAccount(ctx, store.SyncLegacyAccountParams{ID: id, Role: string(role)}); err != nil {
		return fmt.Errorf("sync legacy account: %w", err)
	}
	return nil
}

// requireControl protects accounts that are more than a member of this tenant, see User.Shared.
func requireControl(p access.Principal, m store.GetMemberRow) error {
	if shared(m) && !p.Operator && m.User.ID != p.ID {
		return apperr.Forbidden("Diese Person nutzt ihr Konto auch außerhalb dieses Vereins. Name und Passwort kann nur der Betreiber ändern.")
	}
	return nil
}

func shared(m store.GetMemberRow) bool { return m.InOtherTenants || m.User.Operator }

func getMember(ctx context.Context, q *store.Queries, p access.Principal, id int64) (store.GetMemberRow, error) {
	m, err := q.GetMember(ctx, store.GetMemberParams{TenantID: p.TenantID, UserID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return store.GetMemberRow{}, apperr.NotFound("Konto nicht gefunden.")
	}
	if err != nil {
		return store.GetMemberRow{}, fmt.Errorf("get member: %w", err)
	}
	return m, nil
}

func validAreaIDs(ctx context.Context, q *store.Queries, p access.Principal, ids []int64) ([]int64, error) {
	ids = slices.Clone(ids)
	slices.Sort(ids)
	ids = slices.Compact(ids)
	if len(ids) == 0 {
		return []int64{}, nil
	}
	n, err := q.CountAreasByIDs(ctx, store.CountAreasByIDsParams{TenantID: p.TenantID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("count areas: %w", err)
	}
	if n != int64(len(ids)) {
		return nil, apperr.Invalid("Mindestens ein Bereich existiert nicht.")
	}
	return ids, nil
}

func setAreas(ctx context.Context, q *store.Queries, p access.Principal, userID int64, areaIDs []int64) error {
	if err := q.DeleteUserAreas(ctx, store.DeleteUserAreasParams{TenantID: p.TenantID, UserID: userID}); err != nil {
		return fmt.Errorf("clear user areas: %w", err)
	}
	if len(areaIDs) == 0 {
		return nil
	}
	if err := q.AddUserAreas(ctx, store.AddUserAreasParams{TenantID: p.TenantID, UserID: userID, AreaIds: areaIDs}); err != nil {
		return fmt.Errorf("add user areas: %w", err)
	}
	return nil
}

func fromRow(m store.GetMemberRow, areaIDs []int64) User {
	return User{
		ID:                 m.User.ID,
		Username:           m.User.Username,
		DisplayName:        m.User.DisplayName,
		Role:               access.Role(m.MemberRole),
		Active:             m.MemberActive,
		Shared:             shared(m),
		MustChangePassword: m.User.MustChangePassword,
		AreaIDs:            nonNil(areaIDs),
		CreatedAt:          m.User.CreatedAt,
		LastLoginAt:        m.User.LastLoginAt,
	}
}

func nonNil(ids []int64) []int64 {
	if ids == nil {
		return []int64{}
	}
	return ids
}
