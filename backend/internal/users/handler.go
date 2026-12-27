package users

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListUsers(ctx context.Context, req api.ListUsersRequestObject) (api.ListUsersResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListUsers200JSONResponse, 0, len(list))
	for _, u := range list {
		out = append(out, toAPI(u))
	}
	return out, nil
}

func (h *Handler) ListColleagues(ctx context.Context, req api.ListColleaguesRequestObject) (api.ListColleaguesResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Colleagues(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListColleagues200JSONResponse, 0, len(list))
	for _, c := range list {
		out = append(out, api.UserRef{Id: c.ID, DisplayName: c.DisplayName})
	}
	return out, nil
}

func (h *Handler) CreateUser(ctx context.Context, req api.CreateUserRequestObject) (api.CreateUserResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	u, temp, err := h.svc.Create(ctx, p, CreateInput{
		Username:    req.Body.Username,
		DisplayName: req.Body.DisplayName,
		Role:        access.Role(req.Body.Role),
		Departments: departmentsFromAPI(req.Body.Departments),
		AreaIDs:     req.Body.AreaIds,
	})
	if err != nil {
		return nil, err
	}
	return api.CreateUser201JSONResponse(WithPasswordToAPI(u, temp)), nil
}

func (h *Handler) UpdateUser(ctx context.Context, req api.UpdateUserRequestObject) (api.UpdateUserResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	u, err := h.svc.Update(ctx, p, req.UserId, UpdateInput{
		Version:     req.Body.Version,
		DisplayName: req.Body.DisplayName,
		Role:        access.Role(req.Body.Role),
		Departments: departmentsFromAPI(req.Body.Departments),
		Active:      req.Body.Active,
		AreaIDs:     req.Body.AreaIds,
	})
	if err != nil {
		return nil, err
	}
	return api.UpdateUser200JSONResponse(toAPI(u)), nil
}

func (h *Handler) ResetUserPassword(ctx context.Context, req api.ResetUserPasswordRequestObject) (api.ResetUserPasswordResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	u, temp, err := h.svc.ResetPassword(ctx, p, req.UserId)
	if err != nil {
		return nil, err
	}
	return api.ResetUserPassword200JSONResponse{User: toAPI(u), TemporaryPassword: &temp}, nil
}

func (h *Handler) ResetAccountPassword(ctx context.Context, req api.ResetAccountPasswordRequestObject) (api.ResetAccountPasswordResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	u, password, err := h.svc.ResetAnyPassword(ctx, a, req.Body.Username)
	if err != nil {
		return nil, err
	}
	return api.ResetAccountPassword200JSONResponse{
		User: api.UserRef{Id: u.ID, DisplayName: u.DisplayName}, Username: u.Username, TemporaryPassword: password,
	}, nil
}

// WithPasswordToAPI leaves the password out if it is empty, see NewMember.Add.
func WithPasswordToAPI(u User, password string) api.UserWithTemporaryPassword {
	out := api.UserWithTemporaryPassword{User: toAPI(u)}
	if password != "" {
		out.TemporaryPassword = &password
	}
	return out
}

func departmentsFromAPI(in []api.Department) []access.Department {
	out := make([]access.Department, 0, len(in))
	for _, d := range in {
		out = append(out, access.Department(d))
	}
	return out
}

func toAPI(u User) api.User {
	return api.User{
		Version:            u.Version,
		Id:                 u.ID,
		Username:           u.Username,
		DisplayName:        u.DisplayName,
		Role:               api.Role(u.Role),
		Departments:        access.DepartmentsToAPI(u.Departments),
		Active:             u.Active,
		Shared:             u.Shared,
		MustChangePassword: u.MustChangePassword,
		AreaIds:            u.AreaIDs,
		CreatedAt:          u.CreatedAt,
		LastLoginAt:        u.LastLoginAt,
	}
}
