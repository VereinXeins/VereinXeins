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
	d, err := h.svc.Create(ctx, p, req.Body.Name, req.Body.Permissions)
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

func (h *Handler) GetDepartment(ctx context.Context, req api.GetDepartmentRequestObject) (api.GetDepartmentResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.Get(ctx, p, req.Department)
	if err != nil {
		return nil, err
	}
	return api.GetDepartment200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) SetDepartmentPermissions(ctx context.Context, req api.SetDepartmentPermissionsRequestObject) (api.SetDepartmentPermissionsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.SetPermissions(ctx, p, req.Department, req.Body.Version, req.Body.Permissions)
	if err != nil {
		return nil, err
	}
	return api.SetDepartmentPermissions200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) ListPermissions(ctx context.Context, req api.ListPermissionsRequestObject) (api.ListPermissionsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	catalog, err := h.svc.Catalog(p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListPermissions200JSONResponse, 0, len(catalog))
	for _, c := range catalog {
		info := api.PermissionInfo{
			Key: c.Key, Name: c.Name, Description: c.Description, Group: c.Group,
			Standard: []api.Department{}, Administration: c.Administration, Collaboration: c.Collaboration,
		}
		for _, d := range c.Standard {
			info.Standard = append(info.Standard, string(d))
		}
		if c.AppFunction != "" {
			appFunction := api.AppFunctionKey(c.AppFunction)
			info.AppFunction = &appFunction
		}
		out = append(out, info)
	}
	return out, nil
}

func detailToAPI(d Detail) api.DepartmentDetail {
	out := api.DepartmentDetail{Department: toAPI(d.Department), Permissions: d.Permissions, People: make([]api.UserRef, 0, len(d.People))}
	for _, person := range d.People {
		out.People = append(out.People, api.UserRef{Id: person.ID, DisplayName: person.DisplayName})
	}
	return out
}

func (h *Handler) ListDepartmentPermissions(ctx context.Context, req api.ListDepartmentPermissionsRequestObject) (api.ListDepartmentPermissionsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	grants, err := h.svc.Grants(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListDepartmentPermissions200JSONResponse, 0, len(grants))
	for _, g := range grants {
		out = append(out, api.Grant{Department: string(g.Department), Permissions: g.Permissions})
	}
	return out, nil
}
