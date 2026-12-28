package members

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListMembers(ctx context.Context, req api.ListMembersRequestObject) (api.ListMembersResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListMembers200JSONResponse, 0, len(list))
	for _, m := range list {
		out = append(out, toAPI(m))
	}
	return out, nil
}

func (h *Handler) CreateMember(ctx context.Context, req api.CreateMemberRequestObject) (api.CreateMemberResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	b := req.Body
	m, err := h.svc.Create(ctx, p, Input{
		FirstName: b.FirstName, LastName: b.LastName, Email: value(b.Email), Phone: value(b.Phone), GuardianName: value(b.GuardianName),
		TargetGroups: groupsFromAPI(b.TargetGroups), NoEmail: b.EmailAllowed != nil && !*b.EmailAllowed, PreferredChannel: channelFromAPI(b.PreferredChannel),
	})
	if err != nil {
		return nil, err
	}
	return api.CreateMember201JSONResponse(toAPI(m)), nil
}

func (h *Handler) ImportMembers(ctx context.Context, req api.ImportMembersRequestObject) (api.ImportMembersResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	rows := make([]ImportRow, 0, len(req.Body.Rows))
	for _, r := range req.Body.Rows {
		in := trim(Input{FirstName: r.FirstName, LastName: r.LastName, Email: r.Email, Phone: r.Phone, GuardianName: r.GuardianName})
		for _, g := range r.TargetGroups {
			in.TargetGroups = append(in.TargetGroups, TargetGroup(g))
		}
		problem, err := formalProblem(in)
		if err != nil {
			return nil, err
		}
		rows = append(rows, ImportRow{Line: r.Line, Input: in, Problem: problem})
	}
	results, err := h.svc.Import(ctx, p, rows, req.Body.DryRun)
	if err != nil {
		return nil, err
	}
	out := make(api.ImportMembers200JSONResponse, 0, len(results))
	for _, r := range results {
		out = append(out, api.MemberImportResult{Line: r.Line, Status: api.MemberImportStatus(r.Status), Reason: optional(r.Reason)})
	}
	return out, nil
}

func (h *Handler) UpdateMember(ctx context.Context, req api.UpdateMemberRequestObject) (api.UpdateMemberResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	b := req.Body
	m, err := h.svc.Update(ctx, p, req.MemberId, UpdateInput{
		Input: Input{
			FirstName: b.FirstName, LastName: b.LastName, Email: value(b.Email), Phone: value(b.Phone), GuardianName: value(b.GuardianName),
			TargetGroups: groupsFromAPI(b.TargetGroups), NoEmail: !b.EmailAllowed, PreferredChannel: channelFromAPI(b.PreferredChannel),
		},
		Active:  b.Active,
		Version: b.Version,
	})
	if err != nil {
		return nil, err
	}
	return api.UpdateMember200JSONResponse(toAPI(m)), nil
}

func groupsFromAPI(in []api.TargetGroup) []TargetGroup {
	out := make([]TargetGroup, 0, len(in))
	for _, g := range in {
		out = append(out, TargetGroup(g))
	}
	return out
}

func channelFromAPI(in *api.MemberChannel) channels.Key {
	if in == nil {
		return ""
	}
	return channels.Key(*in)
}

func toAPI(m store.Member) api.Member {
	groups := make([]api.TargetGroup, 0, len(m.TargetGroups))
	for _, g := range m.TargetGroups {
		groups = append(groups, api.TargetGroup(g))
	}
	return api.Member{
		Id: m.ID, Version: m.Version, FirstName: m.FirstName, LastName: m.LastName,
		Email: m.Email, Phone: m.Phone, GuardianName: m.GuardianName, TargetGroups: groups, Active: m.Active,
		EmailAllowed: m.EmailAllowed, PreferredChannel: (*api.MemberChannel)(m.PreferredChannel),
	}
}
