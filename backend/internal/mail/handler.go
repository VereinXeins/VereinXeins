package mail

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) GetMailbox(ctx context.Context, req api.GetMailboxRequestObject) (api.GetMailboxResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	state, err := h.svc.Mailbox(ctx, p)
	if err != nil {
		return nil, err
	}
	out := api.GetMailbox200JSONResponse{Available: state.Available, Microsoft: state.Microsoft}
	if state.Mailbox != nil {
		m := toAPI(*state.Mailbox)
		out.Mailbox = &m
	}
	return out, nil
}

func (h *Handler) UpdateMailbox(ctx context.Context, req api.UpdateMailboxRequestObject) (api.UpdateMailboxResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	b := req.Body
	in := UpdateInput{Host: b.Host, Port: int(b.Port), Username: b.Username, SenderAddress: b.SenderAddress, SenderName: b.SenderName, Version: b.Version}
	if b.Password != nil {
		in.Password = *b.Password
	}
	m, err := h.svc.Update(ctx, p, in)
	if err != nil {
		return nil, err
	}
	return api.UpdateMailbox200JSONResponse(toAPI(m)), nil
}

func (h *Handler) DeleteMailbox(ctx context.Context, req api.DeleteMailboxRequestObject) (api.DeleteMailboxResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	if err := h.svc.Delete(ctx, p); err != nil {
		return nil, err
	}
	return api.DeleteMailbox204Response{}, nil
}

func (h *Handler) TestMailbox(ctx context.Context, req api.TestMailboxRequestObject) (api.TestMailboxResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	m, err := h.svc.Test(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.TestMailbox200JSONResponse(toAPI(m)), nil
}

func (h *Handler) StartMicrosoftLogin(ctx context.Context, req api.StartMicrosoftLoginRequestObject) (api.StartMicrosoftLoginResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	url, err := h.svc.StartMicrosoftLogin(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.StartMicrosoftLogin200JSONResponse{Url: url}, nil
}

func (h *Handler) ConnectMicrosoftMailbox(ctx context.Context, req api.ConnectMicrosoftMailboxRequestObject) (api.ConnectMicrosoftMailboxResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	m, err := h.svc.ConnectMicrosoft(ctx, p, req.Body.Code, req.Body.State)
	if err != nil {
		return nil, err
	}
	return api.ConnectMicrosoftMailbox200JSONResponse(toAPI(m)), nil
}

func toAPI(m Mailbox) api.Mailbox {
	out := api.Mailbox{
		Version: m.Version, Kind: api.MailboxKind(m.Kind), LoginLost: m.LoginLost,
		SenderAddress: m.SenderAddress, SenderName: m.SenderName, TestedAt: m.TestedAt,
	}
	if m.Kind == kindSMTP {
		port := api.MailPort(m.Port)
		out.Host, out.Port, out.Username = &m.Host, &port, &m.Username
	}
	return out
}
