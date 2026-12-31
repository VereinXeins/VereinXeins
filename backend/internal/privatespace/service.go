// Package privatespace creates the tenant that belongs to a single account and that nobody else can enter.
package privatespace

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const (
	department = "private"
	// name is what the department and the area are called. Both have to exist, but the interface shows neither.
	name = "Privat"
)

type Service struct {
	pool                      *pgxpool.Pool
	appFunctions, permissions []string
}

// NewService takes the app functions that work in a private space. Its owner gets all their permissions.
func NewService(pool *pgxpool.Pool, catalog access.Catalog, appFunctions ...string) *Service {
	s := &Service{pool: pool, appFunctions: appFunctions}
	for _, p := range catalog {
		if slices.Contains(appFunctions, p.AppFunction) {
			s.permissions = append(s.permissions, p.Key)
		}
	}
	return s
}

// Ensure returns the private space of the account and creates it the first time, also if several requests ask at once.
func (s *Service) Ensure(ctx context.Context, a access.Account) (uuid.UUID, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, fmt.Errorf("generate tenant id: %w", err)
	}
	err = database.InTenant(ctx, s.pool, id, func(q *store.Queries) error {
		// A request that comes second waits here until the first one is done.
		created, err := q.CreatePrivateTenant(ctx, store.CreatePrivateTenantParams{ID: id, OwnerID: a.ID})
		if err != nil {
			return fmt.Errorf("create private tenant: %w", err)
		}
		if created == 0 {
			if id, err = q.GetPrivateTenantID(ctx, a.ID); err != nil {
				return fmt.Errorf("get private tenant: %w", err)
			}
			return nil
		}
		return s.furnish(ctx, q, access.Principal{Account: a, TenantID: id})
	})
	return id, err
}

func (s *Service) furnish(ctx context.Context, q *store.Queries, p access.Principal) error {
	if _, err := q.CreateDepartment(ctx, store.CreateDepartmentParams{TenantID: p.TenantID, Key: department, Name: name}); err != nil {
		return fmt.Errorf("create department: %w", err)
	}
	if err := q.AddDepartmentPermissions(ctx, store.AddDepartmentPermissionsParams{TenantID: p.TenantID, DepartmentKey: department, Permissions: s.permissions}); err != nil {
		return fmt.Errorf("permit department: %w", err)
	}
	if err := q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: p.TenantID, UserID: p.ID, Admin: false}); err != nil {
		return fmt.Errorf("create membership: %w", err)
	}
	if err := departments.Assign(ctx, q, p.TenantID, p.ID, department); err != nil {
		return err
	}
	if err := q.CreatePrivateArea(ctx, store.CreatePrivateAreaParams{OwnerID: p.ID, TenantID: p.TenantID, Name: name}); err != nil {
		return fmt.Errorf("create area: %w", err)
	}
	for _, key := range s.appFunctions {
		if _, err := q.EnableAppFunction(ctx, store.EnableAppFunctionParams{TenantID: p.TenantID, AppFunction: key}); err != nil {
			return fmt.Errorf("switch on %s: %w", key, err)
		}
	}
	return audit.Record(ctx, q, p, audit.Entry{
		Action:     "private_space.created",
		EntityType: "tenant",
		EntityID:   p.TenantID.String(),
		Summary:    "Privaten Raum angelegt",
	})
}
