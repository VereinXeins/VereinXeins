package surveys

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

func (h *Handler) ListSurveyInvitations(ctx context.Context, req api.ListSurveyInvitationsRequestObject) (api.ListSurveyInvitationsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Invitations(ctx, p, req.SurveyId)
	if err != nil {
		return nil, err
	}
	open := make([]api.SurveyInvitation, 0, len(list))
	for _, i := range list {
		open = append(open, api.SurveyInvitation{
			Name: i.Member.FirstName + " " + i.Member.LastName, GuardianName: i.Member.GuardianName,
			Email: i.Member.Email, Phone: i.Member.Phone, Token: i.Token,
		})
	}
	return api.ListSurveyInvitations200JSONResponse{Open: open}, nil
}

func (h *Handler) RecordSurveyReminder(ctx context.Context, req api.RecordSurveyReminderRequestObject) (api.RecordSurveyReminderResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.RecordReminder(ctx, p, req.SurveyId, req.Body.Number)
	if err != nil {
		return nil, err
	}
	return api.RecordSurveyReminder200JSONResponse(toAPI(s)), nil
}

func (h *Handler) GetSurveyResults(ctx context.Context, req api.GetSurveyResultsRequestObject) (api.GetSurveyResultsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.Results(ctx, p, req.SurveyId)
	if err != nil {
		return nil, err
	}
	out := api.GetSurveyResults200JSONResponse{
		Options: make([]api.SurveyOptionResult, 0, len(r.Survey.Options)),
		Answers: make([]api.SurveyAnswer, 0, len(r.Answers)),
	}
	for _, o := range r.Survey.Options {
		out.Options = append(out.Options, api.SurveyOptionResult{Id: o.ID, Label: o.Label, Count: r.Counts[o.ID]})
	}
	for _, a := range r.Answers {
		out.Answers = append(out.Answers, api.SurveyAnswer{Name: a.Name, RespondedAt: a.RespondedAt, OptionIds: a.OptionIDs})
	}
	if r.Missing != nil {
		out.Missing = &r.Missing
	}
	return out, nil
}

func (h *Handler) OpenPublicSurvey(ctx context.Context, req api.OpenPublicSurveyRequestObject) (api.OpenPublicSurveyResponseObject, error) {
	s, err := h.svc.OpenPublic(ctx, req.TenantId, req.Body.Token)
	if err != nil {
		return nil, err
	}
	return api.OpenPublicSurvey200JSONResponse(publicToAPI(s)), nil
}

func (h *Handler) AnswerPublicSurvey(ctx context.Context, req api.AnswerPublicSurveyRequestObject) (api.AnswerPublicSurveyResponseObject, error) {
	s, err := h.svc.Answer(ctx, req.TenantId, req.Body.Token, req.Body.OptionIds)
	if err != nil {
		return nil, err
	}
	return api.AnswerPublicSurvey200JSONResponse(publicToAPI(s)), nil
}

func publicToAPI(s PublicSurvey) api.PublicSurvey {
	out := api.PublicSurvey{
		Name: s.Name, Description: s.Description, Options: optionsToAPI(s.Options), MultipleChoice: s.MultipleChoice,
		Mandatory: s.Mandatory, Deadline: openapi_types.Date{Time: *s.Deadline}, Closed: s.Closed,
	}
	if s.OwnOptionIDs != nil {
		out.OwnOptionIds = &s.OwnOptionIDs
	}
	return out
}

func optionsToAPI(options []store.SurveysOption) []api.SurveyOption {
	out := make([]api.SurveyOption, 0, len(options))
	for _, o := range options {
		out = append(out, api.SurveyOption{Id: o.ID, Label: o.Label})
	}
	return out
}
