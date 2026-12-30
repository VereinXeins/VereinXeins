package surveys

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
)

// reminderCheck is how often the app looks for due reminders.
const reminderCheck = 15 * time.Minute

type remindArgs struct{}

func (remindArgs) Kind() string { return "surveys.remind" }

// Schedule lets the queue send reminders. It has to run before the queue starts.
func (s *Service) Schedule(queue *jobs.Queue) error {
	if err := jobs.Handle(queue, func(ctx context.Context, _ remindArgs) error { return s.Remind(ctx, time.Now()) }); err != nil {
		return err
	}
	queue.Every(reminderCheck, remindArgs{})
	return nil
}

func reminderOccasion(number int) string { return fmt.Sprintf("survey.reminder_%d", number) }

// reminderNumber returns 0 for invitations.
func reminderNumber(m store.MailMessage) int {
	for n := 1; n <= maxReminders; n++ {
		if m.Occasion == reminderOccasion(n) {
			return n
		}
	}
	return 0
}

// Remind sends the automatic reminders that are due in all clubs.
func (s *Service) Remind(ctx context.Context, now time.Time) error {
	if !remindingHours(now) {
		return nil
	}
	tenants, err := tenantfunctions.Tenants(ctx, s.pool)
	if err != nil {
		return err
	}
	var failed []error
	for _, tenant := range tenants {
		if err := s.remindClub(ctx, tenant, now); err != nil {
			failed = append(failed, fmt.Errorf("tenant %s: %w", tenant, err))
		}
	}
	return errors.Join(failed...)
}

func (s *Service) remindClub(ctx context.Context, tenant uuid.UUID, now time.Time) error {
	var ids []uuid.UUID
	err := database.InTenant(ctx, s.pool, tenant, func(q *store.Queries) error {
		var err error
		ids, err = q.ListSurveysToRemind(ctx, store.ListSurveysToRemindParams{TenantID: tenant, Today: calendarDay(now)})
		if err != nil {
			return fmt.Errorf("list surveys to remind: %w", err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	var failed []error
	for _, id := range ids {
		if err := database.InTenant(ctx, s.pool, tenant, func(q *store.Queries) error { return s.remind(ctx, q, tenant, id, now) }); err != nil {
			failed = append(failed, fmt.Errorf("survey %s: %w", id, err))
		}
	}
	return errors.Join(failed...)
}

// remind leaves the reminder for later if the club cannot send mails, so it is made up for as soon as it can.
func (s *Service) remind(ctx context.Context, q *store.Queries, tenant, id uuid.UUID, now time.Time) error {
	available, err := tenantfunctions.Available(ctx, q, tenant, Manifest.Key)
	if err != nil || !available {
		return err
	}
	survey, err := q.LockSurvey(ctx, store.LockSurveyParams{TenantID: tenant, ID: id})
	if err != nil {
		return fmt.Errorf("lock survey: %w", err)
	}
	if !remindsItself(survey) || statusAt(now, survey.Deadline) != Running {
		return nil
	}
	sent, err := q.ListSurveyReminders(ctx, store.ListSurveyRemindersParams{TenantID: tenant, SurveyIds: []uuid.UUID{id}})
	if err != nil {
		return fmt.Errorf("list reminders: %w", err)
	}
	number := dueReminder(*survey.StartedAt, sentDays(sent), now)
	if number == 0 {
		return nil
	}
	if ready, err := s.mailsReady(ctx, q, tenant); err != nil || !ready {
		return err
	}
	mails, err := s.mails.Mails(ctx, q, tenant, id)
	if err != nil {
		return err
	}
	// After a pause the earlier mails go out first, and nobody gets two on the same day.
	if slices.ContainsFunc(mails, func(m store.MailMessage) bool {
		return mail.Status(m.Status) == mail.Waiting ||
			mail.Status(m.Status) == mail.Sent && !calendarDay(*m.SettledAt).Before(calendarDay(now))
	}) {
		return nil
	}
	answers, err := answersOf(ctx, q, survey)
	if err != nil {
		return err
	}
	people, err := participantsOf(ctx, q, survey)
	if err != nil {
		return err
	}
	answered := answeredParticipants(answers)
	var missing []uuid.UUID
	for _, person := range people {
		if !answered[person.id] {
			missing = append(missing, person.member.ID)
		}
	}
	if len(missing) == 0 {
		return nil
	}
	if err := s.mails.Send(ctx, q, tenant, reminderOccasion(number), id, missing); err != nil {
		return err
	}
	// The responsible person agreed to the reminders at the start, so they count as theirs. The log names nobody.
	if err := q.AddSurveyReminder(ctx, store.AddSurveyReminderParams{
		TenantID: tenant, SurveyID: id, Number: int32(number), SentAt: now, SentBy: survey.ResponsibleID,
	}); err != nil {
		return fmt.Errorf("add reminder: %w", err)
	}
	return record(ctx, q, access.Principal{TenantID: tenant}, id, "survey.reminded_automatically",
		fmt.Sprintf("%d. Erinnerung zur Umfrage geht automatisch per E-Mail hinaus", number), map[string]any{"count": len(missing)})
}

func remindsItself(survey store.SurveysSurvey) bool {
	return survey.AutomaticReminders != nil && *survey.AutomaticReminders
}

// SetAutomaticReminders stops the reminders of a running survey or lets them go on.
func (s *Service) SetAutomaticReminders(ctx context.Context, p access.Principal, id uuid.UUID, version int64, active bool) (Survey, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		if err := requireRunning(before); err != nil {
			return err
		}
		if before.AutomaticReminders == nil {
			return apperr.Conflict("Automatische Erinnerungen gibt es nur, wenn die Umfrage mit Einladungen per E-Mail gestartet wurde.")
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if *before.AutomaticReminders == active {
			return nil
		}
		if err := q.SetAutomaticReminders(ctx, store.SetAutomaticRemindersParams{TenantID: p.TenantID, ID: id, Active: active}); err != nil {
			return fmt.Errorf("set automatic reminders: %w", err)
		}
		if active {
			return record(ctx, q, p, id, "survey.reminders_resumed", "Automatische Erinnerungen wieder eingeschaltet", nil)
		}
		return record(ctx, q, p, id, "survey.reminders_stopped", "Automatische Erinnerungen angehalten", nil)
	})
}
