package access

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Role string

const (
	RoleAdmin       Role = "admin"
	RoleContributor Role = "contributor"
)

func (r Role) Valid() bool { return r == RoleAdmin || r == RoleContributor }

// Account is the signed-in person, independent of any tenant.
type Account struct {
	ID          int64
	Version     int64
	Username    string
	DisplayName string
	// Operator may manage tenants. It grants no access to their data.
	Operator           bool
	MustChangePassword bool
	Memberships        []Membership
}

// Membership is the access of an account to one active tenant.
type Membership struct {
	TenantID uuid.UUID
	Name     string
	Kind     string
	Role     Role
	// Departments of the account in this tenant.
	Departments []Department
	// Grants are what the active departments of the account allow in this tenant.
	Grants []Grant
	// Modules that are switched on in this tenant.
	Modules []string
	Setup   Setup
}

// Setup is how far the guided setup of a tenant is.
type Setup struct {
	Version      int64
	SkippedSteps []string
	Finished     bool
}

// Principal is an account acting in one tenant. Without a tenant it stands for a platform action.
type Principal struct {
	Account
	TenantID    uuid.UUID
	Role        Role
	Departments []Department
	Grants      []Grant
	Modules     []string
}

func LoadAccount(ctx context.Context, q *store.Queries, u store.User) (Account, error) {
	rows, err := q.ListAccessibleTenants(ctx, u.ID)
	if err != nil {
		return Account{}, fmt.Errorf("list accessible tenants: %w", err)
	}
	a := Account{
		ID:                 u.ID,
		Version:            u.Version,
		Username:           u.Username,
		DisplayName:        u.DisplayName,
		Operator:           u.Operator,
		MustChangePassword: u.MustChangePassword,
		Memberships:        make([]Membership, 0, len(rows)),
	}
	granted, err := q.ListAccessiblePermissions(ctx, u.ID)
	if err != nil {
		return Account{}, fmt.Errorf("list permissions: %w", err)
	}
	for _, r := range rows {
		a.Memberships = append(a.Memberships, Membership{
			TenantID:    r.ID,
			Name:        r.Name,
			Kind:        r.Kind,
			Role:        Role(r.Role),
			Departments: DepartmentsFromStrings(r.Departments),
			Grants:      grantsOf(r.ID, DepartmentsFromStrings(r.Departments), granted),
			Modules:     r.Modules,
			Setup:       Setup{Version: r.SetupVersion, SkippedSteps: r.SetupSkippedSteps, Finished: r.SetupFinished},
		})
	}
	return a, nil
}

// grantsOf follows the order of the departments, so that answers do not change between requests.
func grantsOf(tenantID uuid.UUID, departments []Department, granted []store.DepartmentPermission) []Grant {
	out := make([]Grant, 0, len(departments))
	for _, d := range departments {
		g := Grant{Department: d, Permissions: []string{}}
		for _, r := range granted {
			if r.TenantID == tenantID && r.DepartmentKey == string(d) {
				g.Permissions = append(g.Permissions, r.Permission)
			}
		}
		out = append(out, g)
	}
	return out
}

// CanSignIn is false for accounts that could not use anything after signing in.
func (a Account) CanSignIn() bool { return a.Operator || len(a.Memberships) > 0 }

// In returns the account as a principal of the tenant. Unknown and foreign tenants fail alike.
func (a Account) In(tenantID uuid.UUID) (Principal, error) {
	for _, m := range a.Memberships {
		if m.TenantID == tenantID {
			return Principal{Account: a, TenantID: tenantID, Role: m.Role, Departments: m.Departments, Grants: m.Grants, Modules: m.Modules}, nil
		}
	}
	return Principal{}, apperr.Forbidden("Kein Zugriff auf diesen Verein.")
}

func (p Principal) IsAdmin() bool { return p.Role == RoleAdmin }

type accountKey struct{}

func WithAccount(ctx context.Context, a Account) context.Context {
	return context.WithValue(ctx, accountKey{}, a)
}

func AccountFrom(ctx context.Context) (Account, bool) {
	a, ok := ctx.Value(accountKey{}).(Account)
	return a, ok
}

// MustAccount is for handlers behind the authentication check; a missing account is a wiring bug.
func MustAccount(ctx context.Context) (Account, error) {
	a, ok := AccountFrom(ctx)
	if !ok {
		return Account{}, apperr.Unauthenticated()
	}
	return a, nil
}

// MustPrincipal returns the signed-in account acting in the tenant of the request.
func MustPrincipal(ctx context.Context, tenantID uuid.UUID) (Principal, error) {
	a, err := MustAccount(ctx)
	if err != nil {
		return Principal{}, err
	}
	return a.In(tenantID)
}

// RequireModule fails like an unknown address if the tenant has not switched the module on.
func RequireModule(p Principal, module string) error {
	if !slices.Contains(p.Modules, module) {
		return apperr.NotFound("Nicht gefunden.")
	}
	return nil
}

func RequireAdmin(p Principal) error {
	if !p.IsAdmin() {
		return apperr.Forbidden("Nur Admins dürfen das.")
	}
	return nil
}

func RequireOperator(a Account) error {
	if !a.Operator {
		return apperr.Forbidden("Nur Betreiber dürfen das.")
	}
	return nil
}

// VisibleAreas returns the areas p works in: all active areas for admins, assigned active areas otherwise.
func VisibleAreas(ctx context.Context, q *store.Queries, p Principal) ([]store.Area, error) {
	if p.IsAdmin() {
		return q.ListActiveAreas(ctx, p.TenantID)
	}
	return q.ListActiveAreasForUser(ctx, store.ListActiveAreasForUserParams{TenantID: p.TenantID, UserID: p.ID})
}

// RequireArea loads an area and checks that p may access it. Admins may also access inactive areas.
func RequireArea(ctx context.Context, q *store.Queries, p Principal, areaID int64) (store.Area, error) {
	area, err := q.GetArea(ctx, store.GetAreaParams{TenantID: p.TenantID, ID: areaID})
	if errors.Is(err, pgx.ErrNoRows) {
		return store.Area{}, apperr.NotFound("Bereich nicht gefunden.")
	}
	if err != nil {
		return store.Area{}, fmt.Errorf("get area: %w", err)
	}
	if p.IsAdmin() {
		return area, nil
	}

	visible, err := q.ListActiveAreasForUser(ctx, store.ListActiveAreasForUserParams{TenantID: p.TenantID, UserID: p.ID})
	if err != nil {
		return store.Area{}, fmt.Errorf("list user areas: %w", err)
	}
	for _, a := range visible {
		if a.ID == areaID {
			return area, nil
		}
	}
	return store.Area{}, apperr.Forbidden("Kein Zugriff auf diesen Bereich.")
}
