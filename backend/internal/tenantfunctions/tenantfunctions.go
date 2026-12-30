// Package tenantfunctions lets operators switch app functions on and off for each tenant.
package tenantfunctions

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

// Manifest is how a app function introduces itself. Name and Description are shown to operators.
type Manifest struct {
	Key, Name, Description string
}

type AppFunction struct {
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
	_, err := q.ShareAvailableAppFunction(ctx, store.ShareAvailableAppFunctionParams{TenantID: tenantID, AppFunction: key})
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("check app function: %w", err)
	}
	return true, nil
}

// Tenants lists the tenants that are not suspended, for regular work of a app function. Each of them still has to be Available.
func Tenants(ctx context.Context, pool *pgxpool.Pool) ([]uuid.UUID, error) {
	rows, err := store.New(pool).ListTenants(ctx)
	if err != nil {
		return nil, fmt.Errorf("list tenants: %w", err)
	}
	var out []uuid.UUID
	for _, r := range rows {
		if r.Tenant.Active {
			out = append(out, r.Tenant.ID)
		}
	}
	return out, nil
}

func (s *Service) List(ctx context.Context, a access.Account, tenantID uuid.UUID) ([]AppFunction, error) {
	if err := access.RequireOperator(a); err != nil {
		return nil, err
	}
	q := store.New(s.pool)
	if _, err := getTenant(ctx, q, tenantID); err != nil {
		return nil, err
	}
	enabled, err := q.ListEnabledAppFunctions(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("list enabled app functions: %w", err)
	}
	out := make([]AppFunction, 0, len(s.manifests))
	for _, m := range s.manifests {
		out = append(out, AppFunction{Manifest: m, Enabled: slices.Contains(enabled, m.Key)})
	}
	return out, nil
}

// SetEnabled is recorded as a platform event, like every other change an operator makes to a tenant.
func (s *Service) SetEnabled(ctx context.Context, a access.Account, tenantID uuid.UUID, key string, enabled bool) (AppFunction, error) {
	if err := access.RequireOperator(a); err != nil {
		return AppFunction{}, err
	}
	i := slices.IndexFunc(s.manifests, func(m Manifest) bool { return m.Key == key })
	if i < 0 {
		return AppFunction{}, apperr.NotFound("App-Funktion nicht gefunden.")
	}
	appFunction := AppFunction{Manifest: s.manifests[i], Enabled: enabled}

	err := database.InTx(ctx, s.pool, func(q *store.Queries) error {
		tenant, err := getTenant(ctx, q, tenantID)
		if err != nil {
			return err
		}
		action, state := "app_function.disabled", "ausgeschaltet"
		var changed int64
		if enabled {
			action, state = "app_function.enabled", "eingeschaltet"
			changed, err = q.EnableAppFunction(ctx, store.EnableAppFunctionParams{TenantID: tenantID, AppFunction: key})
		} else {
			changed, err = q.DisableAppFunction(ctx, store.DisableAppFunctionParams{TenantID: tenantID, AppFunction: key})
		}
		if err != nil {
			return fmt.Errorf("switch app function: %w", err)
		}
		if changed == 0 {
			return nil
		}
		return audit.Record(ctx, q, access.Principal{Account: a}, audit.Entry{
			Action:     action,
			EntityType: "app_function",
			EntityID:   key,
			Summary:    fmt.Sprintf("App-Funktion %q für %q %s", appFunction.Name, tenant.Name, state),
			Details:    map[string]any{"tenantId": tenantID},
		})
	})
	if err != nil {
		return AppFunction{}, err
	}
	return appFunction, nil
}

func getTenant(ctx context.Context, q *store.Queries, id uuid.UUID) (store.Tenant, error) {
	row, err := q.GetTenant(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return store.Tenant{}, apperr.NotFound("Verein nicht gefunden.")
	}
	if err != nil {
		return store.Tenant{}, fmt.Errorf("get tenant: %w", err)
	}
	return row.Tenant, nil
}

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListTenantAppFunctions(ctx context.Context, req api.ListTenantAppFunctionsRequestObject) (api.ListTenantAppFunctionsResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, a, req.TenantId)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTenantAppFunctions200JSONResponse, 0, len(list))
	for _, m := range list {
		out = append(out, toAPI(m))
	}
	return out, nil
}

func (h *Handler) UpdateTenantAppFunction(ctx context.Context, req api.UpdateTenantAppFunctionRequestObject) (api.UpdateTenantAppFunctionResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	m, err := h.svc.SetEnabled(ctx, a, req.TenantId, string(req.AppFunctionKey), req.Body.Enabled)
	if err != nil {
		return nil, err
	}
	return api.UpdateTenantAppFunction200JSONResponse(toAPI(m)), nil
}

func toAPI(m AppFunction) api.AppFunction {
	return api.AppFunction{Key: api.AppFunctionKey(m.Key), Name: m.Name, Description: m.Description, Enabled: m.Enabled}
}
