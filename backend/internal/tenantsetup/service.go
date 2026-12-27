// Package tenantsetup remembers how far the admins of a tenant are with its guided setup.
// The data entered on the way belongs to the packages for areas, accounts and members.
package tenantsetup

import (
	"context"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

func (s *Service) Update(ctx context.Context, p access.Principal, in access.Setup) (access.Setup, error) {
	if err := access.RequireAdmin(p); err != nil {
		return access.Setup{}, err
	}
	skipped := append([]string{}, in.SkippedSteps...)
	slices.Sort(skipped)

	var out access.Setup
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		before, err := q.LockTenant(ctx, p.TenantID)
		if err != nil {
			return fmt.Errorf("lock tenant: %w", err)
		}
		out = access.Setup{Version: before.SetupVersion, SkippedSteps: skipped, Finished: in.Finished}
		if slices.Equal(before.SetupSkippedSteps, skipped) && before.SetupFinished == in.Finished {
			return nil
		}
		if err := apperr.CheckVersion(before.SetupVersion, in.Version); err != nil {
			return err
		}
		err = q.UpdateTenantSetup(ctx, store.UpdateTenantSetupParams{ID: p.TenantID, SetupSkippedSteps: skipped, SetupFinished: in.Finished})
		if err != nil {
			return fmt.Errorf("update tenant setup: %w", err)
		}
		out.Version++

		summary := "Ersteinrichtung geändert"
		if in.Finished && !before.SetupFinished {
			summary = "Ersteinrichtung abgeschlossen"
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "setup.updated",
			EntityType: "tenant",
			EntityID:   p.TenantID.String(),
			Summary:    summary,
			Details: map[string]any{
				"before": map[string]any{"skippedSteps": before.SetupSkippedSteps, "finished": before.SetupFinished},
				"after":  map[string]any{"skippedSteps": skipped, "finished": in.Finished},
			},
		})
	})
	if err != nil {
		return access.Setup{}, err
	}
	return out, nil
}
