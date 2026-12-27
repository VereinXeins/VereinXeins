package tenants

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListTenants(ctx context.Context, _ api.ListTenantsRequestObject) (api.ListTenantsResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := h.svc.List(ctx, a)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTenants200JSONResponse, 0, len(rows))
	for _, r := range rows {
		out = append(out, toAPI(r.Tenant, r.Members))
	}
	return out, nil
}

func (h *Handler) CreateTenant(ctx context.Context, req api.CreateTenantRequestObject) (api.CreateTenantResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	created, err := h.svc.Create(ctx, a, CreateInput{
		Name:             req.Body.Name,
		Kind:             string(req.Body.Kind),
		AdminUsername:    req.Body.AdminUsername,
		AdminDisplayName: req.Body.AdminDisplayName,
	})
	if err != nil {
		return nil, err
	}
	return api.CreateTenant201JSONResponse{
		Tenant: toAPI(created.Tenant, 1),
		Admin:  users.WithPasswordToAPI(created.Admin, created.TemporaryPassword),
	}, nil
}

func (h *Handler) UpdateTenant(ctx context.Context, req api.UpdateTenantRequestObject) (api.UpdateTenantResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	row, err := h.svc.Update(ctx, a, req.TenantId, UpdateInput{Version: req.Body.Version, Name: req.Body.Name, Kind: string(req.Body.Kind), Active: req.Body.Active})
	if err != nil {
		return nil, err
	}
	return api.UpdateTenant200JSONResponse(toAPI(row.Tenant, row.Members)), nil
}

func toAPI(t store.Tenant, members int64) api.ManagedTenant {
	return api.ManagedTenant{Id: t.ID, Version: t.Version, Name: t.Name, Kind: api.TenantKind(t.Kind), Active: t.Active, Members: members, CreatedAt: t.CreatedAt}
}
