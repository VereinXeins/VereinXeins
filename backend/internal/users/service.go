package users

import (
	"context"
	"errors"
	"fmt"
	"regexp"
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
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

var emailPattern = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

// User is an account as seen from one tenant: Admin, Departments, Active and AreaIDs describe its membership there.
type User struct {
	ID          int64
	Version     int64
	Username    string
	DisplayName string
	Admin       bool
	Departments []access.Department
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

// Colleague is what everyone who works on a process may know about the other accounts of the tenant.
type Colleague struct {
	ID          int64
	DisplayName string
	Active      bool
	areaIDs     []int64
	departments []access.Department
	permissions []string
}

// HasDepartment is false for deactivated accounts, which keep their departments.
func (c Colleague) HasDepartment(d access.Department) bool {
	return c.Active && slices.Contains(c.departments, d)
}

// Has is false for deactivated accounts, like HasDepartment.
func (c Colleague) Has(permission string) bool {
	return c.Active && slices.Contains(c.permissions, permission)
}

// CanAccess tells whether the person can see the area and what belongs to it: assigned to the active area, or
// holding the permission that opens all areas.
func (c Colleague) CanAccess(area store.Area, everywhere string) bool {
	return c.Has(everywhere) || c.Active && area.Active && slices.Contains(c.areaIDs, area.ID)
}

// Directory lists all accounts of the tenant by name, including deactivated ones. It takes part in the
// transaction of the caller, who has to check whether the names may be shown.
func Directory(ctx context.Context, q *store.Queries, p access.Principal) ([]Colleague, error) {
	rows, err := q.ListMemberNames(ctx, p.TenantID)
	if err != nil {
		return nil, fmt.Errorf("list member names: %w", err)
	}
	out := make([]Colleague, 0, len(rows))
	for _, r := range rows {
		out = append(out, Colleague{ID: r.ID, DisplayName: r.DisplayName, Active: r.Active, areaIDs: r.AreaIds, departments: access.DepartmentsFromStrings(r.Departments), permissions: r.Permissions})
	}
	return out, nil
}

type CreateInput struct {
	Username    string
	DisplayName string
	Admin       bool
	Departments []access.Department
	AreaIDs     []int64
}

// NewMember is a validated person who has not been added to a tenant yet. Preparing is separate from adding
// because hashing the password is too slow to do inside a transaction.
type NewMember struct {
	in                              CreateInput
	displayName                     string
	temporaryPassword, passwordHash string
}

func PrepareMember(ctx context.Context, in CreateInput) (_ NewMember, err error) {
	displayName := strings.TrimSpace(in.DisplayName)
	if displayName == "" {
		return NewMember{}, apperr.Invalid("Bitte einen Namen angeben.")
	}
	password, hash, err := newTemporaryPassword(ctx)
	if err != nil {
		return NewMember{}, err
	}
	return NewMember{in: in, displayName: displayName, temporaryPassword: password, passwordHash: hash}, nil
}

// In sets the departments once they are known, which for a new tenant is after preparing.
func (m NewMember) In(departments ...access.Department) NewMember {
	m.in.Departments = departments
	return m
}

// Add adds the person to the tenant of p. If the login name already has an account, that account becomes a member
// and keeps its name and password; the returned password is then empty.
func (m NewMember) Add(ctx context.Context, q *store.Queries, p access.Principal) (User, string, error) {
	if err := q.LockAccounts(ctx); err != nil {
		return User{}, "", fmt.Errorf("lock accounts: %w", err)
	}
	areaIDs, err := validAreaIDs(ctx, q, p, m.in.AreaIDs)
	if err != nil {
		return User{}, "", err
	}
	departments, err := validDepartments(ctx, q, p, m.in.Departments, nil)
	if err != nil {
		return User{}, "", err
	}
	username := auth.NormalizeUsername(m.in.Username)
	account, err := q.GetUserByUsername(ctx, username)
	exists := err == nil
	if errors.Is(err, pgx.ErrNoRows) {
		if !emailPattern.MatchString(username) {
			return User{}, "", apperr.Invalid("Bitte eine gültige E-Mail-Adresse angeben.")
		}
		account, err = q.CreateUser(ctx, store.CreateUserParams{
			Username:           username,
			DisplayName:        m.displayName,
			PasswordHash:       m.passwordHash,
			MustChangePassword: true,
		})
	}
	if err != nil {
		return User{}, "", fmt.Errorf("find or create account: %w", err)
	}
	err = q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: p.TenantID, UserID: account.ID, Admin: m.in.Admin, Departments: toStrings(departments)})
	if database.IsUniqueViolation(err) {
		return User{}, "", apperr.Conflict("Diese Person hat hier bereits ein Konto.")
	}
	if err != nil {
		return User{}, "", fmt.Errorf("create membership: %w", err)
	}
	if err := setDepartments(ctx, q, p, account.ID, departments); err != nil {
		return User{}, "", err
	}
	if err := setAreas(ctx, q, p, account.ID, areaIDs); err != nil {
		return User{}, "", err
	}
	password := m.temporaryPassword
	summary := "Konto angelegt"
	if exists {
		password = ""
		summary = "Bestehendes Konto aufgenommen"
	}
	member, err := getMember(ctx, q, p, account.ID)
	if err != nil {
		return User{}, "", err
	}
	err = audit.Record(ctx, q, p, audit.Entry{
		Action:     "user.created",
		EntityType: "user",
		EntityID:   audit.ID(account.ID),
		Summary:    summary,
		Details:    map[string]any{"admin": m.in.Admin, "departments": departments, "areaIds": areaIDs, "existingAccount": exists},
	})
	if err != nil {
		return User{}, "", err
	}
	return fromRow(member, areaIDs), password, nil
}

func (s *Service) Create(ctx context.Context, p access.Principal, in CreateInput) (User, string, error) {
	if err := access.RequireAdmin(p); err != nil {
		return User{}, "", err
	}
	member, err := PrepareMember(ctx, in)
	if err != nil {
		return User{}, "", err
	}

	var user User
	var password string
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		user, password, err = member.Add(ctx, q, p)
		return err
	})
	if err != nil {
		return User{}, "", err
	}
	return user, password, nil
}

type UpdateInput struct {
	Version     int64
	DisplayName string
	Admin       bool
	Departments []access.Department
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
		beforeDepartments := access.DepartmentsFromStrings(before.Departments)
		departments, err := validDepartments(ctx, q, p, in.Departments, beforeDepartments)
		if err != nil {
			return err
		}
		renamed := before.User.DisplayName != displayName
		unchanged := !renamed && before.MemberAdmin == in.Admin && before.MemberActive == in.Active &&
			slices.Equal(beforeDepartments, departments) && slices.Equal(beforeAreas, areaIDs)
		if !unchanged {
			if err := apperr.CheckVersion(before.MemberVersion, in.Version); err != nil {
				return err
			}
		}
		if renamed {
			if err := requireControl(p, before); err != nil {
				return err
			}
		}

		losesAdmin := before.MemberAdmin && before.MemberActive && (!in.Admin || !in.Active)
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
			// The name is part of what admins of other tenants edit.
			if err := q.TouchOtherMemberships(ctx, store.TouchOtherMembershipsParams{UserID: id, TenantID: p.TenantID}); err != nil {
				return fmt.Errorf("touch other memberships: %w", err)
			}
		}
		if !unchanged {
			err = q.UpdateMembership(ctx, store.UpdateMembershipParams{
				TenantID: p.TenantID, UserID: id, Admin: in.Admin, Active: in.Active, Departments: toStrings(departments),
			})
			if err != nil {
				return fmt.Errorf("update membership: %w", err)
			}
			if err := setDepartments(ctx, q, p, id, departments); err != nil {
				return err
			}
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
		if unchanged {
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
				"before":      map[string]any{"admin": before.MemberAdmin, "active": before.MemberActive, "departments": beforeDepartments, "areaIds": nonNil(beforeAreas)},
				"after":       map[string]any{"admin": after.MemberAdmin, "active": after.MemberActive, "departments": departments, "areaIds": areaIDs},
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
		areaIDs, err := q.ListUserAreaIDs(ctx, store.ListUserAreaIDsParams{TenantID: p.TenantID, UserID: id})
		if err != nil {
			return fmt.Errorf("list user areas: %w", err)
		}
		row.User.MustChangePassword = true
		user = fromRow(row, areaIDs)
		return resetPassword(ctx, q, p, id, hash)
	})
	if err != nil {
		return User{}, "", err
	}
	return user, tempPassword, nil
}

// ResetAnyPassword is the way for operators to help people whose account is used in several tenants.
func (s *Service) ResetAnyPassword(ctx context.Context, a access.Account, username string) (store.User, string, error) {
	if err := access.RequireOperator(a); err != nil {
		return store.User{}, "", err
	}
	password, hash, err := newTemporaryPassword(ctx)
	if err != nil {
		return store.User{}, "", err
	}

	var user store.User
	err = database.InTx(ctx, s.pool, func(q *store.Queries) error {
		user, err = q.GetUserByUsername(ctx, auth.NormalizeUsername(username))
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("Zu diesem Anmeldenamen gibt es kein Konto.")
		}
		if err != nil {
			return fmt.Errorf("get user: %w", err)
		}
		if user.ID == a.ID {
			return apperr.Invalid("Dein eigenes Passwort änderst du unter „Mein Profil“.")
		}
		return resetPassword(ctx, q, access.Principal{Account: a}, user.ID, hash)
	})
	if err != nil {
		return store.User{}, "", err
	}
	return user, password, nil
}

func resetPassword(ctx context.Context, q *store.Queries, p access.Principal, id int64, hash string) error {
	if err := q.SetUserPassword(ctx, store.SetUserPasswordParams{ID: id, PasswordHash: hash, MustChangePassword: true}); err != nil {
		return fmt.Errorf("set password: %w", err)
	}
	if err := q.DeleteUserSessions(ctx, id); err != nil {
		return fmt.Errorf("end sessions: %w", err)
	}
	return audit.Record(ctx, q, p, audit.Entry{
		Action:     "user.password_reset",
		EntityType: "user",
		EntityID:   audit.ID(id),
		Summary:    "Passwort zurückgesetzt",
	})
}

func newTemporaryPassword(ctx context.Context) (plain, hash string, err error) {
	plain, err = auth.GenerateTemporaryPassword()
	if err != nil {
		return "", "", err
	}
	hash, err = auth.HashPassword(ctx, plain)
	return plain, hash, err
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

// validDepartments returns the chosen departments in the order of the list of the tenant.
// An inactive department can stay with whoever has it, but cannot be given to anyone new.
func validDepartments(ctx context.Context, q *store.Queries, p access.Principal, in, before []access.Department) ([]access.Department, error) {
	known, err := departments.List(ctx, q, p.TenantID)
	if err != nil {
		return nil, err
	}
	out := make([]access.Department, 0, len(in))
	for _, d := range known {
		key := access.Department(d.Key)
		if !slices.Contains(in, key) {
			continue
		}
		if !d.Active && !slices.Contains(before, key) {
			return nil, apperr.Invalid(fmt.Sprintf("Das Ressort %q ist nicht aktiv.", d.Name))
		}
		out = append(out, key)
	}
	for _, d := range in {
		if !slices.Contains(out, d) {
			return nil, apperr.Invalid("Unbekanntes Ressort.")
		}
	}
	return out, nil
}

func setDepartments(ctx context.Context, q *store.Queries, p access.Principal, userID int64, keys []access.Department) error {
	if err := q.ClearMembershipDepartments(ctx, store.ClearMembershipDepartmentsParams{TenantID: p.TenantID, UserID: userID}); err != nil {
		return fmt.Errorf("clear departments: %w", err)
	}
	err := q.AddMembershipDepartments(ctx, store.AddMembershipDepartmentsParams{TenantID: p.TenantID, UserID: userID, Keys: toStrings(keys)})
	if err != nil {
		return fmt.Errorf("set departments: %w", err)
	}
	return nil
}

func toStrings(departments []access.Department) []string {
	out := make([]string, 0, len(departments))
	for _, d := range departments {
		out = append(out, string(d))
	}
	return out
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
		Version:            m.MemberVersion,
		Username:           m.User.Username,
		DisplayName:        m.User.DisplayName,
		Admin:              m.MemberAdmin,
		Departments:        access.DepartmentsFromStrings(m.Departments),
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

// AdoptRoles runs at every start. The release before admin was a flag writes only the role, and it keeps
// running after the migration when a deployment fails. This release writes both, so the role is never older.
//
// The next release stops writing the role and gives the column a default; from then on nothing is adopted,
// so that falling back to this release cannot bring old roles back.
func AdoptRoles(ctx context.Context, pool *pgxpool.Pool) error {
	return database.InTx(ctx, pool, func(q *store.Queries) error {
		if err := q.AdoptRolesOfPreviousRelease(ctx); err != nil {
			return fmt.Errorf("adopt roles of the previous release: %w", err)
		}
		return nil
	})
}
