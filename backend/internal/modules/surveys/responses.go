package surveys

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantmodules"
)

type Invitation struct {
	Member store.Member
	Token  string
}

// Invitations returns the personal links of everyone who has not answered. Whoever has a link can answer
// for that person, so people with mere access to the survey do not get them.
func (s *Service) Invitations(ctx context.Context, p access.Principal, id uuid.UUID) ([]Invitation, error) {
	var out []Invitation
	err := s.read(ctx, p, id, func(q *store.Queries, survey Survey) error {
		if err := requireResponsible(p, survey); err != nil {
			return err
		}
		if err := requireRunning(survey); err != nil {
			return err
		}
		return eachParticipant(ctx, q, survey, func(participant store.SurveysParticipant, m store.Member) {
			if participant.RespondedAt == nil {
				out = append(out, Invitation{Member: m, Token: base64.RawURLEncoding.EncodeToString(participant.Token)})
			}
		})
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
	Name        string
	RespondedAt time.Time
	OptionIDs   []uuid.UUID
}

type Results struct {
	Survey  Survey
	Counts  map[uuid.UUID]int
	Answers []Answer
	// Missing is nil unless people without an answer are to be listed.
	Missing []string
}

func (s *Service) Results(ctx context.Context, p access.Principal, id uuid.UUID) (Results, error) {
	out := Results{Counts: map[uuid.UUID]int{}, Answers: []Answer{}}
	err := s.read(ctx, p, id, func(q *store.Queries, survey Survey) error {
		if survey.Status == Draft {
			return apperr.Conflict("Die Umfrage ist noch nicht gestartet.")
		}
		out.Survey = survey
		if missingListed(survey.Mandatory, *survey.Deadline, time.Now()) {
			out.Missing = []string{}
		}
		answered := map[uuid.UUID]int{}
		err := eachParticipant(ctx, q, survey, func(participant store.SurveysParticipant, m store.Member) {
			name := m.FirstName + " " + m.LastName
			if participant.RespondedAt != nil {
				answered[participant.ID] = len(out.Answers)
				out.Answers = append(out.Answers, Answer{Name: name, RespondedAt: *participant.RespondedAt})
			} else if out.Missing != nil {
				out.Missing = append(out.Missing, name)
			}
		})
		if err != nil {
			return err
		}
		// Read after the participants: an answer that arrives in between still counts as missing, but never gets lost.
		rows, err := q.ListSurveyResponseOptions(ctx, store.ListSurveyResponseOptionsParams{TenantID: p.TenantID, SurveyID: id})
		if err != nil {
			return fmt.Errorf("list answers: %w", err)
		}
		for _, r := range rows {
			if i, ok := answered[r.ParticipantID]; ok {
				out.Answers[i].OptionIDs = append(out.Answers[i].OptionIDs, r.OptionID)
				out.Counts[r.OptionID]++
			}
		}
		return nil
	})
	return out, err
}

// PublicSurvey is what a participant sees through the personal link.
type PublicSurvey struct {
	store.SurveysSurvey
	Options []store.SurveysOption
	Closed  bool
	// OwnOptionIDs is nil until the participant has answered.
	OwnOptionIDs []uuid.UUID
}

func (s *Service) OpenPublic(ctx context.Context, tenantID uuid.UUID, token string) (PublicSurvey, error) {
	var out PublicSurvey
	err := s.public(ctx, tenantID, token, func(q *store.Queries, secret []byte) error {
		participant, err := q.GetSurveyParticipantByToken(ctx, store.GetSurveyParticipantByTokenParams{TenantID: tenantID, Token: secret})
		if err != nil {
			return linkNotFound(err)
		}
		out, err = publicSurvey(ctx, q, participant)
		return err
	})
	return out, err
}

// Answer stores the answer of a participant. It is final.
func (s *Service) Answer(ctx context.Context, tenantID uuid.UUID, token string, optionIDs []uuid.UUID) (PublicSurvey, error) {
	var out PublicSurvey
	err := s.public(ctx, tenantID, token, func(q *store.Queries, secret []byte) error {
		participant, err := q.LockSurveyParticipantByToken(ctx, store.LockSurveyParticipantByTokenParams{TenantID: tenantID, Token: secret})
		if err != nil {
			return linkNotFound(err)
		}
		survey, err := publicSurvey(ctx, q, participant)
		if err != nil {
			return err
		}
		if participant.RespondedAt != nil {
			return apperr.Conflict("Über diesen Link wurde schon geantwortet. Eine Antwort lässt sich nicht mehr ändern.")
		}
		if survey.Closed {
			return apperr.Conflict("Die Frist ist abgelaufen. Deine Antwort wurde nicht gespeichert.")
		}
		chosen, err := choose(survey, optionIDs)
		if err != nil {
			return err
		}
		if err := q.AddSurveyResponseOptions(ctx, store.AddSurveyResponseOptionsParams{
			TenantID: tenantID, SurveyID: survey.ID, ParticipantID: participant.ID, OptionIds: chosen,
		}); err != nil {
			return fmt.Errorf("add answer: %w", err)
		}
		if err := q.MarkSurveyParticipantResponded(ctx, store.MarkSurveyParticipantRespondedParams{
			TenantID: tenantID, ID: participant.ID, RespondedAt: time.Now(),
		}); err != nil {
			return fmt.Errorf("mark participant: %w", err)
		}
		survey.OwnOptionIDs = chosen
		out = survey
		// Neither the member nor the answer may be traceable in the audit log.
		return record(ctx, q, access.Principal{TenantID: tenantID}, survey.ID, "survey.answered", "Antwort auf Umfrage eingegangen", nil)
	})
	return out, err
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

// public runs fn for a personal link. Every reason why a link does not work looks the same from outside.
func (s *Service) public(ctx context.Context, tenantID uuid.UUID, token string, fn func(q *store.Queries, secret []byte) error) error {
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
		return fn(q, secret)
	})
}

func publicSurvey(ctx context.Context, q *store.Queries, participant store.SurveysParticipant) (PublicSurvey, error) {
	row, err := q.GetSurvey(ctx, store.GetSurveyParams{TenantID: participant.TenantID, ID: participant.SurveyID})
	if err != nil {
		return PublicSurvey{}, fmt.Errorf("get survey: %w", err)
	}
	out := PublicSurvey{SurveysSurvey: row, Closed: statusAt(time.Now(), row.Deadline) == Closed}
	out.Options, err = q.ListSurveyOptions(ctx, store.ListSurveyOptionsParams{TenantID: row.TenantID, SurveyIds: []uuid.UUID{row.ID}})
	if err != nil {
		return PublicSurvey{}, fmt.Errorf("list options: %w", err)
	}
	if participant.RespondedAt != nil {
		out.OwnOptionIDs, err = q.ListOwnSurveyResponseOptions(ctx, store.ListOwnSurveyResponseOptionsParams{TenantID: row.TenantID, ParticipantID: participant.ID})
		if err != nil {
			return PublicSurvey{}, fmt.Errorf("list own answer: %w", err)
		}
	}
	return out, nil
}

// eachParticipant calls fn for all participants, sorted by the name of the member.
func eachParticipant(ctx context.Context, q *store.Queries, survey Survey, fn func(store.SurveysParticipant, store.Member)) error {
	participants, err := q.ListSurveyParticipants(ctx, store.ListSurveyParticipantsParams{TenantID: survey.TenantID, SurveyID: survey.ID})
	if err != nil {
		return fmt.Errorf("list participants: %w", err)
	}
	byMember := make(map[uuid.UUID]store.SurveysParticipant, len(participants))
	ids := make([]uuid.UUID, 0, len(participants))
	for _, participant := range participants {
		byMember[participant.MemberID] = participant
		ids = append(ids, participant.MemberID)
	}
	list, err := members.ByID(ctx, q, survey.TenantID, ids)
	if err != nil {
		return err
	}
	for _, m := range list {
		fn(byMember[m.ID], m)
	}
	return nil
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

func linkNotFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound("Dieser Link ist nicht gültig.")
	}
	return fmt.Errorf("get participant: %w", err)
}
