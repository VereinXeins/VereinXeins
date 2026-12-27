// Package tenantmodules lets the admins of a tenant switch modules on and off.
package tenantmodules

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// Manifest is how a module introduces itself. Name and Description are shown to admins.
type Manifest struct {
	Key, Name, Description string
}

type Module struct {
	Manifest
	Enabled bool
}

type Service struct {
	pool      *pgxpool.Pool
	manifests []Manifest
}

func NewService(pool *pgxpool.Pool, manifests ...Manifest) *Service {
	return &Service{pool: pool, manifests: manifests}
}

// Available is for requests without an account. It is false for suspended and unknown tenants as well.
// The answer holds until the transaction of the caller ends, because suspending and switching off wait for it.
func Available(ctx context.Context, q *store.Queries, tenantID uuid.UUID, key string) (bool, error) {
	_, err := q.ShareAvailableModule(ctx, store.ShareAvailableModuleParams{TenantID: tenantID, Module: key})
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("check module: %w", err)
	}
	return true, nil
}

func (s *Service) List(p access.Principal) ([]Module, error) {
	if err := access.RequireAdmin(p); err != nil {
		return nil, err
	}
	out := make([]Module, 0, len(s.manifests))
	for _, m := range s.manifests {
		out = append(out, Module{Manifest: m, Enabled: slices.Contains(p.Modules, m.Key)})
	}
	return out, nil
}

func (s *Service) SetEnabled(ctx context.Context, p access.Principal, key string, enabled bool) (Module, error) {
	if err := access.RequireAdmin(p); err != nil {
		return Module{}, err
	}
	i := slices.IndexFunc(s.manifests, func(m Manifest) bool { return m.Key == key })
	if i < 0 {
		return Module{}, apperr.NotFound("Modul nicht gefunden.")
	}
	module := Module{Manifest: s.manifests[i], Enabled: enabled}
	action, summary := "module.disabled", fmt.Sprintf("Modul %q ausgeschaltet", module.Name)
	if enabled {
		action, summary = "module.enabled", fmt.Sprintf("Modul %q eingeschaltet", module.Name)
	}

	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		var changed int64
		var err error
		if enabled {
			changed, err = q.EnableModule(ctx, store.EnableModuleParams{TenantID: p.TenantID, Module: key})
		} else {
			changed, err = q.DisableModule(ctx, store.DisableModuleParams{TenantID: p.TenantID, Module: key})
		}
		if err != nil {
			return fmt.Errorf("switch module: %w", err)
		}
		if changed == 0 {
			return nil
		}
		return audit.Record(ctx, q, p, audit.Entry{Action: action, EntityType: "module", EntityID: key, Summary: summary})
	})
	return module, err
}

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListModules(ctx context.Context, req api.ListModulesRequestObject) (api.ListModulesResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListModules200JSONResponse, 0, len(list))
	for _, m := range list {
		out = append(out, toAPI(m))
	}
	return out, nil
}

func (h *Handler) UpdateModule(ctx context.Context, req api.UpdateModuleRequestObject) (api.UpdateModuleResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	m, err := h.svc.SetEnabled(ctx, p, string(req.ModuleKey), req.Body.Enabled)
	if err != nil {
		return nil, err
	}
	return api.UpdateModule200JSONResponse(toAPI(m)), nil
}

func toAPI(m Module) api.Module {
	return api.Module{Key: api.ModuleKey(m.Key), Name: m.Name, Description: m.Description, Enabled: m.Enabled}
}
