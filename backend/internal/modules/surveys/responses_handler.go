package surveys

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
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
	out := api.GetSurveyDistribution200JSONResponse{MailsPaused: d.MailsPaused, Recipients: make([]api.SurveyRecipient, 0, len(d.Recipients))}
	if d.Token != "" {
		out.Token = &d.Token
	}
	for _, r := range d.Recipients {
		recipient := api.SurveyRecipient{
			ParticipantId: r.ParticipantID, Name: memberName(r.Member), GuardianName: r.Member.GuardianName,
			Email: r.Member.Email, Phone: r.Member.Phone, Answered: r.Answered, PreferredChannel: (*api.MemberChannel)(r.Member.PreferredChannel),
		}
		if m := r.Mail; m != nil {
			recipient.Mail = &api.SurveyMail{Id: m.ID, Status: api.MailStatus(m.Status), Reason: (*api.MailReason)(m.Reason), SettledAt: m.SettledAt}
			if n := reminderNumber(*m); n > 0 {
				recipient.Mail.Reminder = &n
			}
		}
		out.Recipients = append(out.Recipients, recipient)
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

func (h *Handler) SetAutomaticReminders(ctx context.Context, req api.SetAutomaticRemindersRequestObject) (api.SetAutomaticRemindersResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	s, err := h.svc.SetAutomaticReminders(ctx, p, req.SurveyId, req.Body.Version, req.Body.Active)
	if err != nil {
		return nil, err
	}
	return api.SetAutomaticReminders200JSONResponse(toAPI(s)), nil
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
		Version:   r.Survey.Version,
		Counted:   int(r.Survey.Responded),
		Questions: make([]api.SurveyQuestionResult, 0, len(r.Questions)),
		Answers:   make([]api.SurveyAnswer, 0, len(r.Answers)),
	}
	for _, q := range r.Questions {
		out.Questions = append(out.Questions, questionResultToAPI(q))
	}
	for _, a := range r.Answers {
		answer := api.SurveyAnswer{Id: a.ID, Name: *a.Name, ReceivedAt: a.ReceivedAt, Values: valuesToAPI(a.Values), Counted: a.Counted}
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
	in := AnswerInput{Values: valuesFromAPI(req.Body.Values)}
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
		Name: s.Name, Description: s.Description, Items: itemsToAPI(s.Items),
		Mandatory: s.Mandatory, Anonymous: s.Anonymous, Deadline: openapi_types.Date{Time: *s.Deadline}, Closed: s.Closed,
	}
}

func (h *Handler) PreviewSurveyInvitation(ctx context.Context, req api.PreviewSurveyInvitationRequestObject) (api.PreviewSurveyInvitationResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	preview, err := h.svc.PreviewInvitation(ctx, p, req.SurveyId, req.Params.Deadline.Time)
	if err != nil {
		return nil, err
	}
	out := api.PreviewSurveyInvitation200JSONResponse{
		Ready: preview.Ready, Subject: preview.Subject, Text: preview.Text, Reached: preview.Reached, Unreached: []api.UnreachedPeople{},
		ReminderText: preview.Reminder.Text, ReminderDays: []openapi_types.Date{},
	}
	for _, day := range preview.ReminderDays {
		out.ReminderDays = append(out.ReminderDays, openapi_types.Date{Time: day})
	}
	for _, u := range preview.Unreached {
		out.Unreached = append(out.Unreached, api.UnreachedPeople{Reason: api.MailReason(u.Reason), Count: u.Count})
	}
	return out, nil
}

func (h *Handler) RepeatSurveyMails(ctx context.Context, req api.RepeatSurveyMailsRequestObject) (api.RepeatSurveyMailsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	if err := h.svc.RepeatMails(ctx, p, req.SurveyId, req.Body.MailIds); err != nil {
		return nil, err
	}
	return api.RepeatSurveyMails204Response{}, nil
}
