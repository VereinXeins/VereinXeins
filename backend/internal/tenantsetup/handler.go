package tenantsetup

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) UpdateTenantSetup(ctx context.Context, req api.UpdateTenantSetupRequestObject) (api.UpdateTenantSetupResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	in := access.Setup{Version: req.Body.Version, Finished: req.Body.Finished}
	for _, step := range req.Body.SkippedSteps {
		in.SkippedSteps = append(in.SkippedSteps, string(step))
	}
	setup, err := h.svc.Update(ctx, p, in)
	if err != nil {
		return nil, err
	}
	return api.UpdateTenantSetup200JSONResponse(access.SetupToAPI(setup)), nil
}
