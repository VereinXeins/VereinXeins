package departments

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListDepartments(ctx context.Context, req api.ListDepartmentsRequestObject) (api.ListDepartmentsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListDepartments200JSONResponse, 0, len(list))
	for _, d := range list {
		out = append(out, toAPI(d))
	}
	return out, nil
}

func (h *Handler) CreateDepartment(ctx context.Context, req api.CreateDepartmentRequestObject) (api.CreateDepartmentResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.Create(ctx, p, req.Body.Name)
	if err != nil {
		return nil, err
	}
	return api.CreateDepartment201JSONResponse(toAPI(d)), nil
}

func (h *Handler) UpdateDepartment(ctx context.Context, req api.UpdateDepartmentRequestObject) (api.UpdateDepartmentResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.Update(ctx, p, UpdateInput{Key: req.Department, Version: req.Body.Version, Name: req.Body.Name, Active: req.Body.Active})
	if err != nil {
		return nil, err
	}
	return api.UpdateDepartment200JSONResponse(toAPI(d)), nil
}

func toAPI(d store.Department) api.DepartmentInfo {
	return api.DepartmentInfo{Key: d.Key, Version: d.Version, Name: d.Name, Standard: d.Standard, Active: d.Active}
}
