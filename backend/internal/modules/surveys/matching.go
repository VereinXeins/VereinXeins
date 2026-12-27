package surveys

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// identity is what people type in, without differences in case and spacing. Both parts are needed, because
// brothers and sisters often share the e-mail address of a parent.
type identity struct {
	name, email string
}

func newIdentity(name, email string) identity {
	return identity{strings.ToLower(strings.Join(strings.Fields(name), " ")), strings.ToLower(strings.TrimSpace(email))}
}

// identityOf must only be called for answers that are not anonymous.
func identityOf(a store.SurveysAnswer) identity { return newIdentity(*a.Name, *a.Email) }

type participant struct {
	id     uuid.UUID
	member store.Member
}

// match returns the participant an answer belongs to, or nil unless there is exactly one, and whether that was
// decided by hand. Answers of the same person always belong together: a new answer follows the earlier ones, and
// earlier ones without a match follow it as soon as one is found, for example after a corrected e-mail address.
func match(ctx context.Context, q *store.Queries, survey store.SurveysSurvey, who identity) (*uuid.UUID, bool, error) {
	answers, err := answersOf(ctx, q, survey)
	if err != nil {
		return nil, false, err
	}
	var unmatched []uuid.UUID
	for _, a := range answers {
		if identityOf(a) != who {
			continue
		}
		if a.ParticipantID != nil || a.AssignedByHand {
			return a.ParticipantID, a.AssignedByHand, nil
		}
		unmatched = append(unmatched, a.ID)
	}
	people, err := participantsOf(ctx, q, survey)
	if err != nil {
		return nil, false, err
	}
	found := uniqueMatch(people, who)
	if found != nil && len(unmatched) > 0 {
		if err := q.AssignSurveyAnswers(ctx, store.AssignSurveyAnswersParams{TenantID: survey.TenantID, ParticipantID: found, Ids: unmatched}); err != nil {
			return nil, false, fmt.Errorf("assign earlier answers: %w", err)
		}
	}
	return found, false, nil
}

func uniqueMatch(people []participant, who identity) *uuid.UUID {
	var found *uuid.UUID
	for _, person := range people {
		if person.member.Email == nil || newIdentity(memberName(person.member), *person.member.Email) != who {
			continue
		}
		if found != nil {
			return nil
		}
		found = &person.id
	}
	return found
}

// counted returns the answers that count: the first of every person. Answers have to be sorted by time.
func counted(answers []store.SurveysAnswer) map[uuid.UUID]bool {
	out := map[uuid.UUID]bool{}
	seen := map[any]bool{}
	for _, a := range answers {
		var person any
		switch {
		case a.ParticipantID != nil:
			person = *a.ParticipantID
		case a.Name != nil:
			person = identityOf(a)
		default:
			person = a.ID
		}
		if !seen[person] {
			seen[person], out[a.ID] = true, true
		}
	}
	return out
}

func answeredParticipants(answers []store.SurveysAnswer) map[uuid.UUID]bool {
	out := map[uuid.UUID]bool{}
	for _, a := range answers {
		if a.ParticipantID != nil {
			out[*a.ParticipantID] = true
		}
	}
	return out
}

func answersOf(ctx context.Context, q *store.Queries, survey store.SurveysSurvey) ([]store.SurveysAnswer, error) {
	list, err := q.ListSurveyAnswers(ctx, store.ListSurveyAnswersParams{TenantID: survey.TenantID, SurveyIds: []uuid.UUID{survey.ID}})
	if err != nil {
		return nil, fmt.Errorf("list answers: %w", err)
	}
	return list, nil
}

// participantsOf returns everyone who is asked, sorted by the name of the member.
func participantsOf(ctx context.Context, q *store.Queries, survey store.SurveysSurvey) ([]participant, error) {
	rows, err := q.ListSurveyParticipants(ctx, store.ListSurveyParticipantsParams{TenantID: survey.TenantID, SurveyID: survey.ID})
	if err != nil {
		return nil, fmt.Errorf("list participants: %w", err)
	}
	byMember := make(map[uuid.UUID]uuid.UUID, len(rows))
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		byMember[r.MemberID] = r.ID
		ids = append(ids, r.MemberID)
	}
	list, err := members.ByID(ctx, q, survey.TenantID, ids)
	if err != nil {
		return nil, err
	}
	out := make([]participant, 0, len(list))
	for _, m := range list {
		out = append(out, participant{id: byMember[m.ID], member: m})
	}
	return out, nil
}

func memberName(m store.Member) string { return m.FirstName + " " + m.LastName }

func equalID(a, b *uuid.UUID) bool {
	return a == b || a != nil && b != nil && *a == *b
}
