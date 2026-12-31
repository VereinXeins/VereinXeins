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
	// Private is the private space of the account, if it has one. It is never among Memberships, so whoever forgets
	// about it misses private things instead of showing them.
	Private *Membership
}

// Membership is the access of an account to one active tenant.
type Membership struct {
	TenantID uuid.UUID
	Name     string
	Kind     string
	// Admin accounts manage accounts, departments and permissions of the tenant. Everything else comes from departments.
	Admin bool
	// Departments of the account in this tenant.
	Departments []Department
	// Grants are what the active departments of the account allow in this tenant.
	Grants []Grant
	// AppFunctions that are switched on in this tenant.
	AppFunctions []string
	Setup        Setup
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
	TenantID     uuid.UUID
	Admin        bool
	Departments  []Department
	Grants       []Grant
	AppFunctions []string
	// Private is true in the private space of the account.
	Private bool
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
		m := Membership{
			TenantID:     r.ID,
			Name:         r.Name,
			Kind:         r.Kind,
			Admin:        r.Admin,
			Departments:  DepartmentsFromStrings(r.Departments),
			Grants:       grantsOf(r.ID, DepartmentsFromStrings(r.Departments), granted),
			AppFunctions: r.AppFunctions,
			Setup:        Setup{Version: r.SetupVersion, SkippedSteps: r.SetupSkippedSteps, Finished: r.SetupFinished},
		}
		if r.OwnerID != nil {
			a.Private = &m
			continue
		}
		a.Memberships = append(a.Memberships, m)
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
			return a.principal(m), nil
		}
	}
	return Principal{}, apperr.Forbidden("Kein Zugriff auf diesen Verein.")
}

// InWithPrivate is In for what also works in the private space of the account.
func (a Account) InWithPrivate(tenantID uuid.UUID) (Principal, error) {
	if a.Private == nil || a.Private.TenantID != tenantID {
		return a.In(tenantID)
	}
	p := a.principal(*a.Private)
	p.Private = true
	return p, nil
}

func (a Account) principal(m Membership) Principal {
	return Principal{Account: a, TenantID: m.TenantID, Admin: m.Admin, Departments: m.Departments, Grants: m.Grants, AppFunctions: m.AppFunctions}
}

func (p Principal) IsAdmin() bool { return p.Admin }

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

// MustPrincipalWithPrivate is MustPrincipal for operations that also work in the private space of the account.
func MustPrincipalWithPrivate(ctx context.Context, tenantID uuid.UUID) (Principal, error) {
	a, err := MustAccount(ctx)
	if err != nil {
		return Principal{}, err
	}
	return a.InWithPrivate(tenantID)
}

// RequireAppFunction fails like an unknown address if the tenant has not switched the app function on.
func RequireAppFunction(p Principal, appFunction string) error {
	if !slices.Contains(p.AppFunctions, appFunction) {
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

// AssignedAreas returns the active areas the account is assigned to. Being admin adds none.
func AssignedAreas(ctx context.Context, q *store.Queries, p Principal) ([]store.Area, error) {
	return q.ListActiveAreasForUser(ctx, store.ListActiveAreasForUserParams{TenantID: p.TenantID, UserID: p.ID})
}

// RequireArea loads an area and checks that p may access it: an active area p is assigned to, or any area,
// also an inactive one, with the permission everywhere. An empty everywhere opens nothing.
func RequireArea(ctx context.Context, q *store.Queries, p Principal, areaID int64, everywhere string) (store.Area, error) {
	area, err := q.GetArea(ctx, store.GetAreaParams{TenantID: p.TenantID, ID: areaID})
	if errors.Is(err, pgx.ErrNoRows) {
		return store.Area{}, apperr.NotFound("Bereich nicht gefunden.")
	}
	if err != nil {
		return store.Area{}, fmt.Errorf("get area: %w", err)
	}
	if everywhere != "" && p.Has(everywhere) {
		return area, nil
	}

	assigned, err := AssignedAreas(ctx, q, p)
	if err != nil {
		return store.Area{}, fmt.Errorf("list user areas: %w", err)
	}
	for _, a := range assigned {
		if a.ID == areaID {
			return area, nil
		}
	}
	return store.Area{}, apperr.Forbidden("Kein Zugriff auf diesen Bereich.")
}
