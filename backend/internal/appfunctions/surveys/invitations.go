package surveys

import (
	"cmp"
	"context"
	"encoding/base64"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
)

// invitation is the occasion of the mails that go out when a survey starts.
const invitation = "survey.invitation"

type Unreached struct {
	Reason mail.Reason
	Count  int
}

type InvitationPreview struct {
	// Ready is false if the club cannot send mails at the moment.
	Ready bool
	mail.Letter
	Reminder mail.Letter
	// ReminderDays are the days of the automatic reminders, as far as they fit before the deadline.
	ReminderDays []time.Time
	Reached      int
	Unreached    []Unreached
}

// PreviewInvitation shows what would go out if the draft started now. Nothing is sent without someone having seen this.
func (s *Service) PreviewInvitation(ctx context.Context, p access.Principal, id uuid.UUID, deadline time.Time) (InvitationPreview, error) {
	var out InvitationPreview
	err := s.read(ctx, p, id, func(q *store.Queries, survey Survey) error {
		if err := requireResponsible(p, survey); err != nil {
			return err
		}
		if err := requireDraft(survey); err != nil {
			return err
		}
		if err := requireDepartment(p, access.Department(survey.Department)); err != nil {
			return err
		}
		var err error
		if out.Ready, err = s.mailsReady(ctx, q, p.TenantID); err != nil || !out.Ready {
			return err
		}
		people, err := members.InTargetGroups(ctx, q, p, groupsOf(survey))
		if err != nil {
			return err
		}
		counts := map[mail.Reason]int{}
		example := store.Member{FirstName: "Vorname", LastName: "Nachname", Email: new("name@example.org")}
		for _, m := range people {
			reason, err := s.mails.Unreachable(ctx, q, m)
			if err != nil {
				return err
			}
			if reason != "" {
				counts[reason]++
				continue
			}
			if out.Reached == 0 {
				example = m
			}
			out.Reached++
		}
		for reason, count := range counts {
			out.Unreached = append(out.Unreached, Unreached{reason, count})
		}
		slices.SortFunc(out.Unreached, func(a, b Unreached) int { return cmp.Compare(a.Reason, b.Reason) })
		draft := survey.SurveysSurvey
		draft.Deadline = &deadline
		link := s.link(p.TenantID, "…")
		out.Letter, out.Reminder = invitationTo(draft, example, link), reminderTo(draft, example, link)
		for n := 1; n <= maxReminders; n++ {
			if day := calendarDay(time.Now()).AddDate(0, 0, n*reminderInterval); !day.After(deadline) {
				out.ReminderDays = append(out.ReminderDays, day)
			}
		}
		return nil
	})
	return out, err
}

func (s *Service) mailsReady(ctx context.Context, q *store.Queries, tenant uuid.UUID) (bool, error) {
	if s.mails == nil || s.publicURL == "" {
		return false, nil
	}
	return s.mails.Ready(ctx, q, tenant)
}

func (s *Service) requireMails(ctx context.Context, q *store.Queries, tenant uuid.UUID) error {
	ready, err := s.mailsReady(ctx, q, tenant)
	if err == nil && !ready {
		return apperr.Conflict("Euer Verein kann gerade keine E-Mails verschicken. Ein Admin muss den Kanal E-Mail einschalten und das Postfach mit einer Testmail prüfen.")
	}
	return err
}

// invite also takes people who cannot be reached, so the responsible person sees who needs another way.
func (s *Service) invite(ctx context.Context, q *store.Queries, p access.Principal, id uuid.UUID, participants []store.Member) error {
	if err := s.requireMails(ctx, q, p.TenantID); err != nil {
		return err
	}
	ids := make([]uuid.UUID, 0, len(participants))
	for _, m := range participants {
		ids = append(ids, m.ID)
	}
	return s.mails.Send(ctx, q, p.TenantID, invitation, id, ids)
}

// RepeatMails sends mails again that failed or were dropped.
func (s *Service) RepeatMails(ctx context.Context, p access.Principal, id uuid.UUID, mailIDs []uuid.UUID) error {
	_, err := s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		if err := requireRunning(before); err != nil {
			return err
		}
		if err := s.requireMails(ctx, q, p.TenantID); err != nil {
			return err
		}
		n, err := s.mails.Repeat(ctx, q, p.TenantID, id, mailIDs)
		if err != nil || n == 0 {
			return err
		}
		return record(ctx, q, p, id, "survey.mails_repeated", "Mails zur Umfrage erneut verschickt", map[string]any{"count": n})
	})
	return err
}

// latestMails returns the last mail to each member, and whether mails wait for the mailbox to be put in order.
func (s *Service) latestMails(ctx context.Context, q *store.Queries, survey Survey) (map[uuid.UUID]*store.MailMessage, bool, error) {
	if s.mails == nil {
		return nil, false, nil
	}
	list, err := s.mails.Mails(ctx, q, survey.TenantID, survey.ID)
	if err != nil {
		return nil, false, err
	}
	out := make(map[uuid.UUID]*store.MailMessage, len(list))
	waiting := remindsItself(survey.SurveysSurvey) && survey.NextReminder != nil
	for i, m := range list {
		out[m.MemberID] = &list[i]
		waiting = waiting || mail.Status(m.Status) == mail.Waiting
	}
	if !waiting {
		return out, false, nil
	}
	ready, err := s.mailsReady(ctx, q, survey.TenantID)
	return out, !ready, err
}

func (s *Service) writeInvitation(ctx context.Context, q *store.Queries, tenant, id uuid.UUID, m store.Member) (*mail.Letter, error) {
	survey, err := s.stillOpen(ctx, q, tenant, id, m)
	if err != nil || survey == nil {
		return nil, err
	}
	letter := invitationTo(*survey, m, s.link(tenant, base64.RawURLEncoding.EncodeToString(survey.Token)))
	return &letter, nil
}

func (s *Service) writeReminder(ctx context.Context, q *store.Queries, tenant, id uuid.UUID, m store.Member) (*mail.Letter, error) {
	survey, err := s.stillOpen(ctx, q, tenant, id, m)
	if err != nil || survey == nil || !remindsItself(*survey) {
		return nil, err
	}
	letter := reminderTo(*survey, m, s.link(tenant, base64.RawURLEncoding.EncodeToString(survey.Token)))
	return &letter, nil
}

// stillOpen returns the survey if the member can still answer it and has not done so.
func (s *Service) stillOpen(ctx context.Context, q *store.Queries, tenant, id uuid.UUID, m store.Member) (*store.SurveysSurvey, error) {
	available, err := tenantfunctions.Available(ctx, q, tenant, Manifest.Key)
	if err != nil || !available {
		return nil, err
	}
	survey, err := q.GetSurvey(ctx, store.GetSurveyParams{TenantID: tenant, ID: id})
	if err != nil {
		return nil, fmt.Errorf("get survey: %w", err)
	}
	if statusAt(time.Now(), survey.Deadline) != Running {
		return nil, nil
	}
	answered, err := hasAnswered(ctx, q, survey, m.ID)
	if err != nil || answered {
		return nil, err
	}
	return &survey, nil
}

func hasAnswered(ctx context.Context, q *store.Queries, survey store.SurveysSurvey, member uuid.UUID) (bool, error) {
	answers, err := answersOf(ctx, q, survey)
	if err != nil {
		return false, err
	}
	people, err := participantsOf(ctx, q, survey)
	if err != nil {
		return false, err
	}
	answered := answeredParticipants(answers)
	return slices.ContainsFunc(people, func(person participant) bool { return person.member.ID == member && answered[person.id] }), nil
}

// link keeps the token behind "#", so it is never sent to a server as part of an address.
func (s *Service) link(tenant uuid.UUID, token string) string {
	return s.publicURL + "/umfrage/" + tenant.String() + "#" + token
}

func invitationTo(survey store.SurveysSurvey, m store.Member, link string) mail.Letter {
	request := "bitte nimm an der Umfrage „" + survey.Name + "“ teil."
	if m.GuardianName != nil {
		request = "bitte nimm für " + memberName(m) + " an der Umfrage „" + survey.Name + "“ teil."
	}
	return mail.Letter{Subject: "Umfrage: " + survey.Name, Text: letterText(survey, m, link, request)}
}

// reminderTo allows for people whose answer could not be assigned to them.
func reminderTo(survey store.SurveysSurvey, m store.Member, link string) mail.Letter {
	request := "bitte denk an die Teilnahme an der Umfrage „" + survey.Name + "“."
	if m.GuardianName != nil {
		request = "bitte denk an die Teilnahme für " + memberName(m) + " an der Umfrage „" + survey.Name + "“."
	}
	return mail.Letter{Subject: "Erinnerung an die Umfrage: " + survey.Name, Text: letterText(survey, m, link, request+" Wer schon geantwortet hat, muss nichts mehr tun.")}
}

// letterText names the member and the address to enter, because only both together assign the answer.
func letterText(survey store.SurveysSurvey, m store.Member, link, request string) string {
	greeting := m.FirstName
	if m.GuardianName != nil {
		greeting = *m.GuardianName
	}
	until := "Antworten ist bis " + survey.Deadline.Format("02.01.2006") + " möglich."
	if survey.Mandatory {
		until += " Die Teilnahme ist Pflicht."
	}
	hint := "Die Umfrage ist anonym. Bitte antworte nur einmal."
	if !survey.Anonymous {
		hint = "Bitte gib dort diesen Namen und diese E-Mail-Adresse an, damit die Antwort richtig zugeordnet wird:\n" + memberName(m) + "\n" + *m.Email
	}
	return strings.Join([]string{"Hallo " + greeting + ",", request, survey.Description, until, link, hint}, "\n\n") + "\n"
}
