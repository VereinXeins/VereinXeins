package auth

import (
	"bytes"
	"context"

	"github.com/google/uuid"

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
	me, err := h.me(ctx, a)
	if err != nil {
		return nil, err
	}
	cookie := sessionCookie(session, h.secureCookie)
	return api.CompleteSetup201JSONResponse{Body: me, Headers: api.CompleteSetup201ResponseHeaders{SetCookie: &cookie}}, nil
}

func (h *Handler) Login(ctx context.Context, req api.LoginRequestObject) (api.LoginResponseObject, error) {
	a, session, err := h.svc.Login(ctx, req.Body.Username, req.Body.Password, clientFrom(ctx))
	if err != nil {
		return nil, err
	}
	me, err := h.me(ctx, a)
	if err != nil {
		return nil, err
	}
	cookie := sessionCookie(session, h.secureCookie)
	return api.Login200JSONResponse{Body: me, Headers: api.Login200ResponseHeaders{SetCookie: &cookie}}, nil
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
	me, err := h.me(ctx, a)
	if err != nil {
		return nil, err
	}
	return api.GetMe200JSONResponse(me), nil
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

func (h *Handler) ChangeDisplayName(ctx context.Context, req api.ChangeDisplayNameRequestObject) (api.ChangeDisplayNameResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.svc.ChangeDisplayName(ctx, a, req.Body.Version, req.Body.DisplayName); err != nil {
		return nil, err
	}
	return api.ChangeDisplayName204Response{}, nil
}

func (h *Handler) GetOwnPicture(ctx context.Context, _ api.GetOwnPictureRequestObject) (api.GetOwnPictureResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	p, err := h.svc.Picture(ctx, a)
	if err != nil {
		return nil, err
	}
	nosniff := "nosniff"
	return api.GetOwnPicture200ImageResponse{
		Body:          bytes.NewReader(p.Data),
		ContentType:   p.ContentType,
		ContentLength: int64(len(p.Data)),
		Headers:       api.GetOwnPicture200ResponseHeaders{XContentTypeOptions: &nosniff},
	}, nil
}

func (h *Handler) SaveOwnPicture(ctx context.Context, req api.SaveOwnPictureRequestObject) (api.SaveOwnPictureResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.svc.SavePicture(ctx, a, req.Body); err != nil {
		return nil, err
	}
	return api.SaveOwnPicture204Response{}, nil
}

func (h *Handler) DeleteOwnPicture(ctx context.Context, _ api.DeleteOwnPictureRequestObject) (api.DeleteOwnPictureResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.svc.DeletePicture(ctx, a); err != nil {
		return nil, err
	}
	return api.DeleteOwnPicture204Response{}, nil
}

func (h *Handler) me(ctx context.Context, a access.Account) (api.Me, error) {
	pictureUpdatedAt, err := h.svc.PictureTime(ctx, a)
	if err != nil {
		return api.Me{}, err
	}
	tenants := make([]api.Tenant, 0, len(a.Memberships))
	for _, m := range a.Memberships {
		tenants = append(tenants, access.MembershipToAPI(m))
	}
	var privateTenantID *uuid.UUID
	if a.Private != nil {
		privateTenantID = &a.Private.TenantID
	}
	return api.Me{
		User: api.CurrentUser{
			Id:                 a.ID,
			Version:            a.Version,
			Username:           a.Username,
			DisplayName:        a.DisplayName,
			Operator:           a.Operator,
			MustChangePassword: a.MustChangePassword,
			PictureUpdatedAt:   pictureUpdatedAt,
		},
		Tenants:         tenants,
		PrivateTenantId: privateTenantID,
	}, nil
}
