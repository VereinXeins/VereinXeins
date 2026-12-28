package channels

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListTenantChannels(ctx context.Context, req api.ListTenantChannelsRequestObject) (api.ListTenantChannelsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTenantChannels200JSONResponse, 0, len(list))
	for _, c := range list {
		out = append(out, toAPI(c))
	}
	return out, nil
}

func (h *Handler) UpdateTenantChannel(ctx context.Context, req api.UpdateTenantChannelRequestObject) (api.UpdateTenantChannelResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	c, err := h.svc.Update(ctx, p, Channel{Key: Key(req.Channel), Used: req.Body.Used, Note: req.Body.Note, Version: req.Body.Version})
	if err != nil {
		return nil, err
	}
	return api.UpdateTenantChannel200JSONResponse(toAPI(c)), nil
}

func toAPI(c Channel) api.TenantChannel {
	return api.TenantChannel{Channel: api.Channel(c.Key), Version: c.Version, Used: c.Used, Note: c.Note}
}
