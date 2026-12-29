// Package departments holds what the people of a tenant are responsible for: the ten that processes name and its own.
package departments

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const maxNameLength = 60

var errNameTaken = apperr.Conflict("Ein Ressort mit diesem Namen gibt es schon.")

// administrationName is only a start: the tenant may rename the department like any other of its own.
const administrationName = "Verwaltung"

type Service struct {
	pool    *pgxpool.Pool
	catalog access.Catalog
}

func NewService(pool *pgxpool.Pool, catalog access.Catalog) *Service {
	return &Service{pool: pool, catalog: catalog}
}

// CreateStandard gives a new tenant the departments that processes refer to, with our standard permissions,
// and returns the department its admins start in.
func CreateStandard(ctx context.Context, q *store.Queries, tenantID uuid.UUID, catalog access.Catalog) (access.Department, error) {
	for _, d := range access.StandardDepartments() {
		_, err := q.CreateDepartment(ctx, store.CreateDepartmentParams{TenantID: tenantID, Key: string(d), Name: access.StandardName(d), Standard: true})
		if err != nil {
			return "", fmt.Errorf("create department %s: %w", d, err)
		}
	}
	return equip(ctx, q, tenantID, catalog)
}

// equip copies the standard once. From then on only the tenant changes its permissions.
func equip(ctx context.Context, q *store.Queries, tenantID uuid.UUID, catalog access.Catalog) (access.Department, error) {
	for _, d := range access.StandardDepartments() {
		if err := permit(ctx, q, tenantID, string(d), catalog.StandardOf(d)); err != nil {
			return "", err
		}
	}
	known, err := q.ListDepartments(ctx, tenantID)
	if err != nil {
		return "", fmt.Errorf("list departments: %w", err)
	}
	name := administrationName
	for n := 2; slices.ContainsFunc(known, func(d store.Department) bool { return strings.EqualFold(d.Name, name) }); n++ {
		name = fmt.Sprintf("%s %d", administrationName, n)
	}
	key, err := uuid.NewV7()
	if err != nil {
		return "", fmt.Errorf("generate key: %w", err)
	}
	if _, err := q.CreateDepartment(ctx, store.CreateDepartmentParams{TenantID: tenantID, Key: key.String(), Name: name}); err != nil {
		return "", fmt.Errorf("create department for admins: %w", err)
	}
	if err := permit(ctx, q, tenantID, key.String(), catalog.Administration()); err != nil {
		return "", err
	}
	if err := q.MarkPermissionsSeeded(ctx, tenantID); err != nil {
		return "", fmt.Errorf("mark tenant as equipped: %w", err)
	}
	return access.Department(key.String()), nil
}

func permit(ctx context.Context, q *store.Queries, tenantID uuid.UUID, key string, permissions []string) error {
	err := q.AddDepartmentPermissions(ctx, store.AddDepartmentPermissionsParams{TenantID: tenantID, DepartmentKey: key, Permissions: permissions})
	if err != nil {
		return fmt.Errorf("permit department %s: %w", key, err)
	}
	return nil
}

// Assign puts an account into a department in both places the assignment is kept.
func Assign(ctx context.Context, q *store.Queries, tenantID uuid.UUID, userID int64, d access.Department) error {
	if err := q.AssignDepartment(ctx, store.AssignDepartmentParams{TenantID: tenantID, UserID: userID, DepartmentKey: string(d)}); err != nil {
		return fmt.Errorf("assign department: %w", err)
	}
	err := q.NameDepartmentForPreviousRelease(ctx, store.NameDepartmentForPreviousReleaseParams{TenantID: tenantID, UserID: userID, DepartmentKey: string(d)})
	if err != nil {
		return fmt.Errorf("assign department for the previous release: %w", err)
	}
	return nil
}

// Reconcile runs at every start. The release before departments were data keeps running after the migration
// when a deployment fails; it creates tenants without departments and writes assignments only to memberships.
// This release writes both places, so the column always holds the latest state.
//
// Tenants the release before permissions created are equipped once. Permissions a tenant already has stay as they are.
func Reconcile(ctx context.Context, pool *pgxpool.Pool, catalog access.Catalog) error {
	return database.InTx(ctx, pool, func(q *store.Queries) error {
		for _, d := range access.StandardDepartments() {
			err := q.AddMissingStandardDepartment(ctx, store.AddMissingStandardDepartmentParams{Key: string(d), Name: access.StandardName(d)})
			if err != nil {
				return fmt.Errorf("add standard department %s: %w", d, err)
			}
		}
		if err := q.DropAssignmentsMissingInMemberships(ctx); err != nil {
			return fmt.Errorf("drop stale assignments: %w", err)
		}
		if err := q.AddAssignmentsFromMemberships(ctx); err != nil {
			return fmt.Errorf("add missing assignments: %w", err)
		}
		bare, err := q.LockTenantsWithoutPermissions(ctx)
		if err != nil {
			return fmt.Errorf("list tenants without permissions: %w", err)
		}
		for _, tenantID := range bare {
			administration, err := equip(ctx, q, tenantID, catalog)
			if err != nil {
				return err
			}
			admins, err := q.ListAdminIDs(ctx, tenantID)
			if err != nil {
				return fmt.Errorf("list admins: %w", err)
			}
			for _, userID := range admins {
				if err := Assign(ctx, q, tenantID, userID, administration); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// List returns the standard departments in the order people know them, then the own ones by name.
func List(ctx context.Context, q *store.Queries, tenantID uuid.UUID) ([]store.Department, error) {
	rows, err := q.ListDepartments(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("list departments: %w", err)
	}
	order := access.StandardDepartments()
	slices.SortStableFunc(rows, func(a, b store.Department) int {
		return position(order, a) - position(order, b)
	})
	return rows, nil
}

func position(order []access.Department, d store.Department) int {
	if i := slices.Index(order, access.Department(d.Key)); d.Standard && i >= 0 {
		return i
	}
	return len(order)
}

func (s *Service) List(ctx context.Context, p access.Principal) ([]store.Department, error) {
	var out []store.Department
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		out, err = List(ctx, q, p.TenantID)
		return err
	})
	return out, err
}

func (s *Service) Create(ctx context.Context, p access.Principal, name string) (store.Department, error) {
	if err := access.RequireAdmin(p); err != nil {
		return store.Department{}, err
	}
	name, err := cleanName(name)
	if err != nil {
		return store.Department{}, err
	}
	key, err := uuid.NewV7()
	if err != nil {
		return store.Department{}, fmt.Errorf("generate key: %w", err)
	}

	var out store.Department
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		out, err = q.CreateDepartment(ctx, store.CreateDepartmentParams{TenantID: p.TenantID, Key: key.String(), Name: name})
		if database.IsUniqueViolation(err) {
			return errNameTaken
		}
		if err != nil {
			return fmt.Errorf("create department: %w", err)
		}
		// Until admins choose the permissions themselves, a new department can do what own ones always could.
		permissions := s.catalog.Collaboration()
		if err := permit(ctx, q, p.TenantID, out.Key, permissions); err != nil {
			return err
		}
		after := state(out)
		after["permissions"] = permissions
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "department.created",
			EntityType: "department",
			EntityID:   out.Key,
			Summary:    fmt.Sprintf("Ressort %q angelegt", out.Name),
			Details:    map[string]any{"after": after},
		})
	})
	return out, err
}

type UpdateInput struct {
	Key     string
	Version int64
	Name    string
	Active  bool
}

func (s *Service) Update(ctx context.Context, p access.Principal, in UpdateInput) (store.Department, error) {
	if err := access.RequireAdmin(p); err != nil {
		return store.Department{}, err
	}
	name, err := cleanName(in.Name)
	if err != nil {
		return store.Department{}, err
	}

	var out store.Department
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		before, err := q.LockDepartment(ctx, store.LockDepartmentParams{TenantID: p.TenantID, Key: in.Key})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("Ressort nicht gefunden.")
		}
		if err != nil {
			return fmt.Errorf("lock department: %w", err)
		}
		out = before
		if before.Name == name && before.Active == in.Active {
			return nil
		}
		if before.Standard {
			return apperr.Conflict("Standardressorts lassen sich nicht ändern.")
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}
		out, err = q.UpdateDepartment(ctx, store.UpdateDepartmentParams{TenantID: p.TenantID, Key: in.Key, Name: name, Active: in.Active})
		if database.IsUniqueViolation(err) {
			return errNameTaken
		}
		if err != nil {
			return fmt.Errorf("update department: %w", err)
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "department.updated",
			EntityType: "department",
			EntityID:   out.Key,
			Summary:    summary(before, out),
			Details:    map[string]any{"before": state(before), "after": state(out)},
		})
	})
	return out, err
}

func summary(before, after store.Department) string {
	switch {
	case before.Active && !after.Active:
		return fmt.Sprintf("Ressort %q deaktiviert", after.Name)
	case !before.Active && after.Active:
		return fmt.Sprintf("Ressort %q aktiviert", after.Name)
	default:
		return fmt.Sprintf("Ressort %q in %q umbenannt", before.Name, after.Name)
	}
}

func state(d store.Department) map[string]any {
	return map[string]any{"name": d.Name, "active": d.Active}
}

func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength {
		return "", apperr.Invalid("Bitte einen Namen mit höchstens 60 Zeichen angeben.")
	}
	return name, nil
}
