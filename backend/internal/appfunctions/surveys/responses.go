package surveys

import (
	"context"
	"encoding/base64"
	"encoding/json"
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
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
)

type Recipient struct {
	ParticipantID uuid.UUID
	Member        store.Member
	Answered      bool
	// Mail is the latest one, or nil if the app has not written to the person.
	Mail *store.MailMessage
}

type Distribution struct {
	// Token is empty once the survey is closed.
	Token string
	// MailsPaused means that mails wait until the mailbox of the club is in order.
	MailsPaused bool
	Recipients  []Recipient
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
		if err != nil {
			return err
		}
		mails, paused, err := s.latestMails(ctx, q, survey)
		if err != nil {
			return err
		}
		out.MailsPaused = paused
		for _, person := range people {
			out.Recipients = append(out.Recipients, Recipient{
				ParticipantID: person.id, Member: person.member, Answered: answered[person.id], Mail: mails[person.member.ID],
			})
		}
		return nil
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
	Values     []Value
	Counted    bool
}

type Results struct {
	Survey    Survey
	Questions []QuestionResult
	// Answers is empty for anonymous surveys, so that time and combination of answers identify nobody.
	Answers []Answer
	// Missing is nil unless people without an answer are to be listed.
	Missing []string
}

func (s *Service) Results(ctx context.Context, p access.Principal, id uuid.UUID) (Results, error) {
	var out Results
	err := s.read(ctx, p, id, func(q *store.Queries, survey Survey) error {
		if err := requireStarted(survey); err != nil {
			return err
		}
		answers, err := answersOf(ctx, q, survey.SurveysSurvey)
		if err != nil {
			return err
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
		var evaluated [][]Value
		for _, a := range answers {
			values, err := decodeValues(a.Content)
			if err != nil {
				return err
			}
			if counts[a.ID] {
				evaluated = append(evaluated, values)
			}
			if !survey.Anonymous {
				answer := Answer{SurveysAnswer: a, Values: values, Counted: counts[a.ID]}
				if a.ParticipantID != nil {
					answer.MemberName = names[*a.ParticipantID]
				}
				out.Answers = append(out.Answers, answer)
			}
		}
		out.Questions = evaluate(survey.Items, evaluated)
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

// maxAnswers bounds what strangers with the general link can store. Answers and their audit entries cannot be deleted.
const maxAnswers = 5000

// PublicSurvey is what everyone with the general link sees.
type PublicSurvey struct {
	store.SurveysSurvey
	Items  []Item
	Closed bool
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
	Values      []Value
}

// Answer stores an answer. It is final. The caller must not learn whether the person is a member or has answered
// before, so a repeated answer is kept as well and only sorted out in the results.
func (s *Service) Answer(ctx context.Context, tenantID uuid.UUID, token string, in AnswerInput) error {
	return s.public(ctx, tenantID, token, func(q *store.Queries, survey PublicSurvey) error {
		if survey.Closed {
			return apperr.Conflict("Die Frist ist abgelaufen. Deine Antwort wurde nicht gespeichert.")
		}
		received, err := q.CountSurveyAnswers(ctx, store.CountSurveyAnswersParams{TenantID: tenantID, SurveyID: survey.ID})
		if err != nil {
			return fmt.Errorf("count answers: %w", err)
		}
		if received >= maxAnswers {
			return apperr.Conflict("Diese Umfrage nimmt keine weiteren Antworten an. Bitte wende dich an deinen Verein.")
		}
		values, err := checkValues(survey.Items, in.Values)
		if err != nil {
			return err
		}
		content, err := json.Marshal(values)
		if err != nil {
			return fmt.Errorf("encode answer: %w", err)
		}
		id, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("generate id: %w", err)
		}
		answer := store.AddSurveyAnswerParams{ID: id, TenantID: tenantID, SurveyID: survey.ID, Content: content, ReceivedAt: time.Now()}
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
		// Neither the person nor the answer may be traceable in the audit log.
		return record(ctx, q, access.Principal{TenantID: tenantID}, survey.ID, "survey.answered", "Antwort auf Umfrage eingegangen", nil)
	})
}

// read holds a shared lock, so access cannot be withdrawn between the check and reading names and answers.
func (s *Service) read(ctx context.Context, p access.Principal, id uuid.UUID, fn func(q *store.Queries, survey Survey) error) error {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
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
		available, err := tenantfunctions.Available(ctx, q, tenantID, Manifest.Key)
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
		items, err := decodeForm(row.Form)
		if err != nil {
			return err
		}
		return fn(q, PublicSurvey{SurveysSurvey: row, Items: items, Closed: statusAt(time.Now(), row.Deadline) == Closed})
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
