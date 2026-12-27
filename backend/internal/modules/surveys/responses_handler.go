package surveys

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

func (h *Handler) GetSurveyDistribution(ctx context.Context, req api.GetSurveyDistributionRequestObject) (api.GetSurveyDistributionResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.Distribution(ctx, p, req.SurveyId)
	if err != nil {
		return nil, err
	}
	out := api.GetSurveyDistribution200JSONResponse{Recipients: make([]api.SurveyRecipient, 0, len(d.Recipients))}
	if d.Token != "" {
		out.Token = &d.Token
	}
	for _, r := range d.Recipients {
		out.Recipients = append(out.Recipients, api.SurveyRecipient{
			ParticipantId: r.ParticipantID, Name: memberName(r.Member), GuardianName: r.Member.GuardianName,
			Email: r.Member.Email, Phone: r.Member.Phone, Answered: r.Answered,
		})
	}
	return out, nil
}

func (h *Handler) AssignSurveyAnswer(ctx context.Context, req api.AssignSurveyAnswerRequestObject) (api.AssignSurveyAnswerResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.AssignAnswer(ctx, p, req.SurveyId, req.AnswerId, req.Body.Version, req.Body.ParticipantId)
	if err != nil {
		return nil, err
	}
	return api.AssignSurveyAnswer200JSONResponse(toAPI(s)), nil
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
		Version: r.Survey.Version,
		Counted: int(r.Survey.Responded),
		Options: make([]api.SurveyOptionResult, 0, len(r.Survey.Options)),
		Answers: make([]api.SurveyAnswer, 0, len(r.Answers)),
	}
	for _, o := range r.Survey.Options {
		out.Options = append(out.Options, api.SurveyOptionResult{Id: o.ID, Label: o.Label, Count: r.Counts[o.ID]})
	}
	for _, a := range r.Answers {
		answer := api.SurveyAnswer{Id: a.ID, Name: *a.Name, ReceivedAt: a.ReceivedAt, OptionIds: a.OptionIDs, Counted: a.Counted}
		if r.Survey.ResponsibleID == p.ID {
			answer.Email = a.Email
		}
		if a.ParticipantID != nil {
			answer.Member = &api.SurveyAnswerMember{ParticipantId: *a.ParticipantID, Name: a.MemberName}
		}
		out.Answers = append(out.Answers, answer)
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
	in := AnswerInput{OptionIDs: req.Body.OptionIds}
	if req.Body.Name != nil {
		in.Name = *req.Body.Name
	}
	if req.Body.Email != nil {
		in.Email = *req.Body.Email
	}
	if err := h.svc.Answer(ctx, req.TenantId, req.Body.Token, in); err != nil {
		return nil, err
	}
	return api.AnswerPublicSurvey204Response{}, nil
}

func publicToAPI(s PublicSurvey) api.PublicSurvey {
	return api.PublicSurvey{
		Name: s.Name, Description: s.Description, Options: optionsToAPI(s.Options), MultipleChoice: s.MultipleChoice,
		Mandatory: s.Mandatory, Anonymous: s.Anonymous, Deadline: openapi_types.Date{Time: *s.Deadline}, Closed: s.Closed,
	}
}

func optionsToAPI(options []store.SurveysOption) []api.SurveyOption {
	out := make([]api.SurveyOption, 0, len(options))
	for _, o := range options {
		out = append(out, api.SurveyOption{Id: o.ID, Label: o.Label})
	}
	return out
}
