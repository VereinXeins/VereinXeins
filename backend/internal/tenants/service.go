package tenants

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var errNameTaken = apperr.Conflict("Ein Verein mit diesem Namen existiert bereits.")

// Service manages tenants for operators. Its changes are platform events, invisible to the tenants.
type Service struct {
	pool    *pgxpool.Pool
	catalog access.Catalog
}

func NewService(pool *pgxpool.Pool, catalog access.Catalog) *Service {
	return &Service{pool: pool, catalog: catalog}
}

func (s *Service) List(ctx context.Context, a access.Account) ([]store.ListTenantsRow, error) {
	if err := access.RequireOperator(a); err != nil {
		return nil, err
	}
	rows, err := store.New(s.pool).ListTenants(ctx)
	if err != nil {
		return nil, fmt.Errorf("list tenants: %w", err)
	}
	return rows, nil
}

type CreateInput struct {
	Name             string
	Kind             string
	AdminUsername    string
	AdminDisplayName string
}

type Created struct {
	Tenant store.Tenant
	Admin  users.User
	// TemporaryPassword is empty if the admin already had an account.
	TemporaryPassword string
}

func (s *Service) Create(ctx context.Context, a access.Account, in CreateInput) (Created, error) {
	if err := access.RequireOperator(a); err != nil {
		return Created{}, err
	}
	name, err := validateName(in.Name)
	if err != nil {
		return Created{}, err
	}
	admin, err := users.PrepareMember(ctx, users.CreateInput{Username: in.AdminUsername, DisplayName: in.AdminDisplayName, Role: access.RoleAdmin})
	if err != nil {
		return Created{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Created{}, fmt.Errorf("generate tenant id: %w", err)
	}

	var out Created
	err = database.InTx(ctx, s.pool, func(q *store.Queries) error {
		out.Tenant, err = q.CreateTenant(ctx, store.CreateTenantParams{ID: id, Name: name, Kind: in.Kind})
		if database.IsUniqueViolation(err) {
			return errNameTaken
		}
		if err != nil {
			return fmt.Errorf("create tenant: %w", err)
		}
		err := audit.Record(ctx, q, access.Principal{Account: a}, audit.Entry{
			Action:     "tenant.created",
			EntityType: "tenant",
			EntityID:   id.String(),
			Summary:    fmt.Sprintf("Verein %q angelegt", name),
			Details:    map[string]any{"kind": in.Kind},
		})
		if err != nil {
			return err
		}

		administration, err := departments.CreateStandard(ctx, q, id, s.catalog)
		if err != nil {
			return err
		}
		// The platform event had to be written before, because now only rows of the new tenant are accessible.
		if err := q.SetTenant(ctx, id.String()); err != nil {
			return fmt.Errorf("set tenant: %w", err)
		}
		out.Admin, out.TemporaryPassword, err = admin.In(administration).Add(ctx, q, access.Principal{Account: a, TenantID: id, Role: access.RoleAdmin})
		return err
	})
	if err != nil {
		return Created{}, err
	}
	return out, nil
}

type UpdateInput struct {
	Version int64
	Name    string
	Kind    string
	Active  bool
}

func (s *Service) Update(ctx context.Context, a access.Account, id uuid.UUID, in UpdateInput) (store.GetTenantRow, error) {
	if err := access.RequireOperator(a); err != nil {
		return store.GetTenantRow{}, err
	}
	name, err := validateName(in.Name)
	if err != nil {
		return store.GetTenantRow{}, err
	}

	var tenant store.GetTenantRow
	err = database.InTx(ctx, s.pool, func(q *store.Queries) error {
		before, err := q.LockTenant(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("Verein nicht gefunden.")
		}
		if err != nil {
			return fmt.Errorf("lock tenant: %w", err)
		}
		if before.Name == name && before.Kind == in.Kind && before.Active == in.Active {
			return getTenant(ctx, q, id, &tenant)
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}
		err = q.UpdateTenant(ctx, store.UpdateTenantParams{ID: id, Name: name, Kind: in.Kind, Active: in.Active})
		if database.IsUniqueViolation(err) {
			return errNameTaken
		}
		if err != nil {
			return fmt.Errorf("update tenant: %w", err)
		}
		if err := getTenant(ctx, q, id, &tenant); err != nil {
			return err
		}
		return audit.Record(ctx, q, access.Principal{Account: a}, audit.Entry{
			Action:     "tenant.updated",
			EntityType: "tenant",
			EntityID:   id.String(),
			Summary:    fmt.Sprintf("Verein %q geändert", name),
			Details: map[string]any{
				"before": map[string]any{"name": before.Name, "kind": before.Kind, "active": before.Active},
				"after":  map[string]any{"name": name, "kind": in.Kind, "active": in.Active},
			},
		})
	})
	return tenant, err
}

func getTenant(ctx context.Context, q *store.Queries, id uuid.UUID, out *store.GetTenantRow) (err error) {
	if *out, err = q.GetTenant(ctx, id); err != nil {
		return fmt.Errorf("get tenant: %w", err)
	}
	return nil
}

func validateName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", apperr.Invalid("Bitte einen Namen für den Verein angeben.")
	}
	return name, nil
}
