package surveys

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListSurveys(ctx context.Context, req api.ListSurveysRequestObject) (api.ListSurveysResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListSurveys200JSONResponse, 0, len(list))
	for _, s := range list {
		out = append(out, toAPI(s))
	}
	return out, nil
}

func (h *Handler) GetSurvey(ctx context.Context, req api.GetSurveyRequestObject) (api.GetSurveyResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.Get(ctx, p, req.SurveyId)
	if err != nil {
		return nil, err
	}
	return api.GetSurvey200JSONResponse(toAPI(s)), nil
}

func (h *Handler) CreateSurvey(ctx context.Context, req api.CreateSurveyRequestObject) (api.CreateSurveyResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.Create(ctx, p, inputFromAPI(*req.Body))
	if err != nil {
		return nil, err
	}
	return api.CreateSurvey201JSONResponse(toAPI(s)), nil
}

func (h *Handler) UpdateSurvey(ctx context.Context, req api.UpdateSurveyRequestObject) (api.UpdateSurveyResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	b := req.Body
	s, err := h.svc.Update(ctx, p, req.SurveyId, b.Version, inputFromAPI(api.SurveyInput{
		Name: b.Name, Description: b.Description, Department: b.Department, Items: b.Items,
		Mandatory: b.Mandatory, Anonymous: b.Anonymous, TargetGroups: b.TargetGroups,
	}))
	if err != nil {
		return nil, err
	}
	return api.UpdateSurvey200JSONResponse(toAPI(s)), nil
}

func (h *Handler) StartSurvey(ctx context.Context, req api.StartSurveyRequestObject) (api.StartSurveyResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.Start(ctx, p, req.SurveyId, req.Body.Version, req.Body.Deadline.Time, req.Body.SendMails != nil && *req.Body.SendMails)
	if err != nil {
		return nil, err
	}
	return api.StartSurvey200JSONResponse(toAPI(s)), nil
}

func (h *Handler) ListSurveyViewerCandidates(ctx context.Context, req api.ListSurveyViewerCandidatesRequestObject) (api.ListSurveyViewerCandidatesResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	people, err := h.svc.ViewerCandidates(ctx, p, req.SurveyId)
	if err != nil {
		return nil, err
	}
	return api.ListSurveyViewerCandidates200JSONResponse(refs(people)), nil
}

func (h *Handler) UpdateSurveyViewers(ctx context.Context, req api.UpdateSurveyViewersRequestObject) (api.UpdateSurveyViewersResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.SetViewers(ctx, p, req.SurveyId, req.Body.Version, req.Body.UserIds)
	if err != nil {
		return nil, err
	}
	return api.UpdateSurveyViewers200JSONResponse(toAPI(s)), nil
}

func inputFromAPI(b api.SurveyInput) Input {
	groups := make([]members.TargetGroup, 0, len(b.TargetGroups))
	for _, g := range b.TargetGroups {
		groups = append(groups, members.TargetGroup(g))
	}
	return Input{
		Name: b.Name, Description: b.Description, Department: access.Department(b.Department), Items: itemsFromAPI(b.Items),
		Mandatory: b.Mandatory, Anonymous: b.Anonymous, TargetGroups: groups,
	}
}

func refs(people []Person) []api.UserRef {
	out := make([]api.UserRef, 0, len(people))
	for _, p := range people {
		out = append(out, api.UserRef{Id: p.ID, DisplayName: p.Name})
	}
	return out
}

func toAPI(s Survey) api.Survey {
	groups := make([]api.TargetGroup, 0, len(s.TargetGroups))
	for _, g := range s.TargetGroups {
		groups = append(groups, api.TargetGroup(g))
	}
	out := api.Survey{
		Id: s.ID, Version: s.Version, Name: s.Name, Description: s.Description, Department: api.Department(s.Department),
		Items: itemsToAPI(s.Items), Mandatory: s.Mandatory, Anonymous: s.Anonymous, TargetGroups: groups,
		Status: api.SurveyStatus(s.Status), StartedAt: s.StartedAt, Viewers: refs(s.Viewers), Participants: s.Participants, Responded: s.Responded,
		Responsible: api.UserRef{Id: s.Responsible.ID, DisplayName: s.Responsible.Name},
	}
	if s.DueReminder > 0 {
		out.DueReminder = &s.DueReminder
	}
	out.AutomaticReminders = s.AutomaticReminders
	if s.NextReminder != nil {
		out.NextReminder = &openapi_types.Date{Time: *s.NextReminder}
	}
	if n := len(s.Reminders); n > 0 {
		out.LastReminder = &api.SurveyReminder{Number: int(s.Reminders[n-1].Number), SentAt: s.Reminders[n-1].SentAt}
	}
	if s.Deadline != nil {
		out.Deadline = &openapi_types.Date{Time: *s.Deadline}
	}
	return out
}
