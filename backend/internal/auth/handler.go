package auth

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type Handler struct {
	svc          *Service
	secureCookie bool
}

func NewHandler(svc *Service, secureCookie bool) *Handler {
	return &Handler{svc: svc, secureCookie: secureCookie}
}

func (h *Handler) GetSetupStatus(ctx context.Context, _ api.GetSetupStatusRequestObject) (api.GetSetupStatusResponseObject, error) {
	required, err := h.svc.SetupRequired(ctx)
	if err != nil {
		return nil, err
	}
	return api.GetSetupStatus200JSONResponse{Required: required, CodeRequired: required && h.svc.SetupCodeRequired()}, nil
}

func (h *Handler) CompleteSetup(ctx context.Context, req api.CompleteSetupRequestObject) (api.CompleteSetupResponseObject, error) {
	var code string
	if req.Body.SetupCode != nil {
		code = *req.Body.SetupCode
	}
	a, session, err := h.svc.Setup(ctx, SetupInput{
		Code:        code,
		TenantName:  req.Body.TenantName,
		TenantKind:  string(req.Body.TenantKind),
		Username:    req.Body.Username,
		DisplayName: req.Body.DisplayName,
		Password:    req.Body.Password,
	}, clientFrom(ctx))
	if err != nil {
		return nil, err
	}
	cookie := sessionCookie(session, h.secureCookie)
	return api.CompleteSetup201JSONResponse{Body: toMe(a), Headers: api.CompleteSetup201ResponseHeaders{SetCookie: &cookie}}, nil
}

func (h *Handler) Login(ctx context.Context, req api.LoginRequestObject) (api.LoginResponseObject, error) {
	a, session, err := h.svc.Login(ctx, req.Body.Username, req.Body.Password, clientFrom(ctx))
	if err != nil {
		return nil, err
	}
	cookie := sessionCookie(session, h.secureCookie)
	return api.Login200JSONResponse{Body: toMe(a), Headers: api.Login200ResponseHeaders{SetCookie: &cookie}}, nil
}

func (h *Handler) Logout(ctx context.Context, _ api.LogoutRequestObject) (api.LogoutResponseObject, error) {
	if err := h.svc.Logout(ctx, tokenFrom(ctx)); err != nil {
		return nil, err
	}
	cookie := clearedCookie(h.secureCookie)
	return api.Logout204Response{Headers: api.Logout204ResponseHeaders{SetCookie: &cookie}}, nil
}

func (h *Handler) GetMe(ctx context.Context, _ api.GetMeRequestObject) (api.GetMeResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	return api.GetMe200JSONResponse(toMe(a)), nil
}

func (h *Handler) ChangePassword(ctx context.Context, req api.ChangePasswordRequestObject) (api.ChangePasswordResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.svc.ChangePassword(ctx, a, clientFrom(ctx), tokenFrom(ctx), req.Body.CurrentPassword, req.Body.NewPassword); err != nil {
		return nil, err
	}
	return api.ChangePassword204Response{}, nil
}

func toMe(a access.Account) api.Me {
	tenants := make([]api.Tenant, 0, len(a.Memberships))
	for _, m := range a.Memberships {
		tenants = append(tenants, access.MembershipToAPI(m))
	}
	return api.Me{
		User: api.CurrentUser{
			Id:                 a.ID,
			Username:           a.Username,
			DisplayName:        a.DisplayName,
			Operator:           a.Operator,
			MustChangePassword: a.MustChangePassword,
		},
		Tenants: tenants,
	}
}
