package surveys

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantmodules"
)

type Recipient struct {
	ParticipantID uuid.UUID
	Member        store.Member
	Answered      bool
}

type Distribution struct {
	// Token is empty once the survey is closed.
	Token      string
	Recipients []Recipient
}

// Distribution returns the general link and contact data, which people with mere access to the survey do not get.
func (s *Service) Distribution(ctx context.Context, p access.Principal, id uuid.UUID) (Distribution, error) {
	var out Distribution
	err := s.read(ctx, p, id, func(q *store.Queries, survey Survey) error {
		if err := requireResponsible(p, survey); err != nil {
			return err
		}
		if err := requireStarted(survey); err != nil {
			return err
		}
		if survey.Status == Running {
			out.Token = base64.RawURLEncoding.EncodeToString(survey.Token)
		}
		answers, err := answersOf(ctx, q, survey.SurveysSurvey)
		if err != nil {
			return err
		}
		answered := answeredParticipants(answers)
		people, err := participantsOf(ctx, q, survey.SurveysSurvey)
		for _, person := range people {
			out.Recipients = append(out.Recipients, Recipient{ParticipantID: person.id, Member: person.member, Answered: answered[person.id]})
		}
		return err
	})
	return out, err
}

// RecordReminder notes that the responsible person has sent the reminder that is due.
func (s *Service) RecordReminder(ctx context.Context, p access.Principal, id uuid.UUID, number int) (Survey, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		if err := requireRunning(before); err != nil {
			return err
		}
		if before.DueReminder != number {
			return apperr.Conflict("Diese Erinnerung ist gerade nicht fällig.")
		}
		if err := q.AddSurveyReminder(ctx, store.AddSurveyReminderParams{
			TenantID: p.TenantID, SurveyID: id, Number: int32(number), SentAt: time.Now(), SentBy: p.ID,
		}); err != nil {
			return fmt.Errorf("add reminder: %w", err)
		}
		return record(ctx, q, p, id, "survey.reminded", fmt.Sprintf("%d. Erinnerung zur Umfrage verschickt", number), nil)
	})
}

type Answer struct {
	store.SurveysAnswer
	// MemberName is empty if no member is assigned.
	MemberName string
	OptionIDs  []uuid.UUID
	Counted    bool
}

type Results struct {
	Survey Survey
	Counts map[uuid.UUID]int
	// Answers is empty for anonymous surveys, so that time and combination of options identify nobody.
	Answers []Answer
	// Missing is nil unless people without an answer are to be listed.
	Missing []string
}

func (s *Service) Results(ctx context.Context, p access.Principal, id uuid.UUID) (Results, error) {
	out := Results{Counts: map[uuid.UUID]int{}}
	err := s.read(ctx, p, id, func(q *store.Queries, survey Survey) error {
		if err := requireStarted(survey); err != nil {
			return err
		}
		answers, err := answersOf(ctx, q, survey.SurveysSurvey)
		if err != nil {
			return err
		}
		// Read after the answers, so that every answer has its options.
		rows, err := q.ListSurveyAnswerOptions(ctx, store.ListSurveyAnswerOptionsParams{TenantID: p.TenantID, SurveyID: id})
		if err != nil {
			return fmt.Errorf("list answer options: %w", err)
		}
		chosen := map[uuid.UUID][]uuid.UUID{}
		for _, r := range rows {
			chosen[r.AnswerID] = append(chosen[r.AnswerID], r.OptionID)
		}
		people, err := participantsOf(ctx, q, survey.SurveysSurvey)
		if err != nil {
			return err
		}
		names := make(map[uuid.UUID]string, len(people))
		for _, person := range people {
			names[person.id] = memberName(person.member)
		}

		counts := counted(answers)
		survey.Responded = int64(len(counts))
		out.Survey = survey
		for _, a := range answers {
			if counts[a.ID] {
				for _, option := range chosen[a.ID] {
					out.Counts[option]++
				}
			}
			if !survey.Anonymous {
				answer := Answer{SurveysAnswer: a, OptionIDs: chosen[a.ID], Counted: counts[a.ID]}
				if a.ParticipantID != nil {
					answer.MemberName = names[*a.ParticipantID]
				}
				out.Answers = append(out.Answers, answer)
			}
		}
		if missingListed(survey.Mandatory, *survey.Deadline, time.Now()) {
			out.Missing = []string{}
			answered := answeredParticipants(answers)
			for _, person := range people {
				if !answered[person.id] {
					out.Missing = append(out.Missing, names[person.id])
				}
			}
		}
		return nil
	})
	return out, err
}

// AssignAnswer corrects who an answer belongs to. All answers with the same name and e-mail address move together.
// Without a participant the assignment is removed.
func (s *Service) AssignAnswer(ctx context.Context, p access.Principal, id, answerID uuid.UUID, version int64, participantID *uuid.UUID) (Survey, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		answers, err := answersOf(ctx, q, before.SurveysSurvey)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(answers, func(a store.SurveysAnswer) bool { return a.ID == answerID })
		if i < 0 {
			return apperr.NotFound("Antwort nicht gefunden.")
		}
		answer := answers[i]
		if answer.Name == nil {
			return apperr.Conflict("Antworten einer anonymen Umfrage lassen sich nicht zuordnen.")
		}
		if equalID(answer.ParticipantID, participantID) {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if participantID != nil {
			people, err := participantsOf(ctx, q, before.SurveysSurvey)
			if err != nil {
				return err
			}
			if !slices.ContainsFunc(people, func(person participant) bool { return person.id == *participantID }) {
				return apperr.Invalid("Diese Person gehört nicht zur Umfrage.")
			}
		}
		var ids []uuid.UUID
		for _, a := range answers {
			if identityOf(a) == identityOf(answer) {
				ids = append(ids, a.ID)
			}
		}
		if err := q.AssignSurveyAnswers(ctx, store.AssignSurveyAnswersParams{TenantID: p.TenantID, ParticipantID: participantID, ByHand: true, Ids: ids}); err != nil {
			return fmt.Errorf("assign answers: %w", err)
		}
		if _, err := q.TouchSurvey(ctx, store.TouchSurveyParams{TenantID: p.TenantID, ID: id}); err != nil {
			return fmt.Errorf("raise version: %w", err)
		}
		return record(ctx, q, p, id, "survey.answer_assigned", "Zuordnung einer Antwort geändert", nil)
	})
}

// PublicSurvey is what everyone with the general link sees.
type PublicSurvey struct {
	store.SurveysSurvey
	Options []store.SurveysOption
	Closed  bool
}

func (s *Service) OpenPublic(ctx context.Context, tenantID uuid.UUID, token string) (PublicSurvey, error) {
	var out PublicSurvey
	err := s.public(ctx, tenantID, token, func(_ *store.Queries, survey PublicSurvey) error {
		out = survey
		return nil
	})
	return out, err
}

type AnswerInput struct {
	Name, Email string
	OptionIDs   []uuid.UUID
}

// Answer stores an answer. It is final. The caller must not learn whether the person is a member or has answered
// before, so a repeated answer is kept as well and only sorted out in the results.
func (s *Service) Answer(ctx context.Context, tenantID uuid.UUID, token string, in AnswerInput) error {
	return s.public(ctx, tenantID, token, func(q *store.Queries, survey PublicSurvey) error {
		if survey.Closed {
			return apperr.Conflict("Die Frist ist abgelaufen. Deine Antwort wurde nicht gespeichert.")
		}
		chosen, err := choose(survey, in.OptionIDs)
		if err != nil {
			return err
		}
		id, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("generate id: %w", err)
		}
		answer := store.AddSurveyAnswerParams{ID: id, TenantID: tenantID, SurveyID: survey.ID, ReceivedAt: time.Now()}
		name, email := strings.TrimSpace(in.Name), strings.TrimSpace(in.Email)
		switch {
		case survey.Anonymous && (name != "" || email != ""):
			return apperr.Invalid("Diese Umfrage ist anonym. Name und E-Mail-Adresse werden nicht gespeichert.")
		case !survey.Anonymous && (name == "" || email == ""):
			return apperr.Invalid("Bitte Name und E-Mail-Adresse angeben.")
		case !survey.Anonymous:
			answer.Name, answer.Email = &name, &email
			if answer.ParticipantID, answer.AssignedByHand, err = match(ctx, q, survey.SurveysSurvey, newIdentity(name, email)); err != nil {
				return err
			}
		}
		if err := q.AddSurveyAnswer(ctx, answer); err != nil {
			return fmt.Errorf("add answer: %w", err)
		}
		if err := q.AddSurveyAnswerOptions(ctx, store.AddSurveyAnswerOptionsParams{
			TenantID: tenantID, SurveyID: survey.ID, AnswerID: id, OptionIds: chosen,
		}); err != nil {
			return fmt.Errorf("add answer options: %w", err)
		}
		// Neither the person nor the answer may be traceable in the audit log.
		return record(ctx, q, access.Principal{TenantID: tenantID}, survey.ID, "survey.answered", "Antwort auf Umfrage eingegangen", nil)
	})
}

// choose returns the wanted options once each, in the order of the survey.
func choose(survey PublicSurvey, wanted []uuid.UUID) ([]uuid.UUID, error) {
	chosen := make([]uuid.UUID, 0, len(wanted))
	for _, o := range survey.Options {
		if slices.Contains(wanted, o.ID) {
			chosen = append(chosen, o.ID)
		}
	}
	for _, id := range wanted {
		if !slices.Contains(chosen, id) {
			return nil, apperr.Invalid("Diese Antwort gehört nicht zur Umfrage.")
		}
	}
	if len(chosen) == 0 {
		return nil, apperr.Invalid("Bitte eine Antwort wählen.")
	}
	if len(chosen) > 1 && !survey.MultipleChoice {
		return nil, apperr.Invalid("Bei dieser Umfrage ist nur eine Antwort möglich.")
	}
	return chosen, nil
}

// read holds a shared lock, so access cannot be withdrawn between the check and reading names and answers.
func (s *Service) read(ctx context.Context, p access.Principal, id uuid.UUID, fn func(q *store.Queries, survey Survey) error) error {
	if err := access.RequireModule(p, Manifest.Key); err != nil {
		return err
	}
	return database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		row, err := q.ShareSurvey(ctx, store.ShareSurveyParams{TenantID: p.TenantID, ID: id})
		if err != nil {
			return notFound(err)
		}
		survey, err := visible(ctx, q, p, row)
		if err != nil {
			return err
		}
		return fn(q, survey)
	})
}

// public runs fn for the general link. Every reason why a link does not work looks the same from outside.
// The shared lock makes answers wait for a changed assignment, which also applies to later answers of that person.
func (s *Service) public(ctx context.Context, tenantID uuid.UUID, token string, fn func(q *store.Queries, survey PublicSurvey) error) error {
	secret, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return linkNotFound(pgx.ErrNoRows)
	}
	return database.InTenant(ctx, s.pool, tenantID, func(q *store.Queries) error {
		available, err := tenantmodules.Available(ctx, q, tenantID, Manifest.Key)
		if err != nil {
			return err
		}
		if !available {
			return linkNotFound(pgx.ErrNoRows)
		}
		row, err := q.ShareSurveyByToken(ctx, store.ShareSurveyByTokenParams{TenantID: tenantID, Token: secret})
		if err != nil {
			return linkNotFound(err)
		}
		options, err := q.ListSurveyOptions(ctx, store.ListSurveyOptionsParams{TenantID: tenantID, SurveyIds: []uuid.UUID{row.ID}})
		if err != nil {
			return fmt.Errorf("list options: %w", err)
		}
		return fn(q, PublicSurvey{SurveysSurvey: row, Options: options, Closed: statusAt(time.Now(), row.Deadline) == Closed})
	})
}

func sentDays(reminders []store.SurveysReminder) []time.Time {
	out := make([]time.Time, 0, len(reminders))
	for _, r := range reminders {
		out = append(out, r.SentAt)
	}
	return out
}

func requireRunning(s Survey) error {
	if s.Status == Running {
		return nil
	}
	return apperr.Conflict("Die Umfrage läuft nicht.")
}

func requireStarted(s Survey) error {
	if s.Status != Draft {
		return nil
	}
	return apperr.Conflict("Die Umfrage ist noch nicht gestartet.")
}

func linkNotFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound("Dieser Link ist nicht gültig.")
	}
	return fmt.Errorf("get survey by token: %w", err)
}
