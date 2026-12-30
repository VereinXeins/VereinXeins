package privatespace

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) CreatePrivateSpace(ctx context.Context, _ api.CreatePrivateSpaceRequestObject) (api.CreatePrivateSpaceResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	id, err := h.svc.Ensure(ctx, a)
	if err != nil {
		return nil, err
	}
	return api.CreatePrivateSpace200JSONResponse{TenantId: id}, nil
}
