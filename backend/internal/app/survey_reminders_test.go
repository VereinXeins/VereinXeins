package app_test

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/appfunctions/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
)

// remindAt looks for due reminders as if it were that hour in Germany today.
func (s *surveyMails) remindAt(hour int) {
	s.t.Helper()
	logger := slog.New(slog.DiscardHandler)
	queue, err := jobs.New(s.app, logger)
	if err != nil {
		s.t.Fatal(err)
	}
	mails, err := mail.NewService(s.app, logger, queue, s.options.Mail)
	if err != nil {
		s.t.Fatal(err)
	}
	berlin, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		s.t.Fatal(err)
	}
	y, m, d := time.Now().In(berlin).Date()
	if err := surveys.NewService(s.app, mails, s.options.PublicURL).Remind(context.Background(), time.Date(y, m, d, hour, 0, 0, 0, berlin)); err != nil {
		s.t.Fatal(err)
	}
}

func (s *surveyMails) later(days int) {
	s.t.Helper()
	daysLater(s.env, s.survey, days)
	if _, err := s.owner.Exec(context.Background(), "UPDATE mail_messages SET settled_at = settled_at - make_interval(days => $1)", days); err != nil {
		s.t.Fatal(err)
	}
}

func (s *surveyMails) reload() api.Survey {
	s.t.Helper()
	var fresh api.Survey
	s.sven.mustDo(http.StatusOK, "GET", surveyPath(s.survey, ""), nil, &fresh)
	s.survey = fresh
	return s.survey
}

func (s *surveyMails) reminders() (n int) {
	s.t.Helper()
	if err := s.owner.QueryRow(context.Background(), "SELECT count(*) FROM surveys.reminders").Scan(&n); err != nil {
		s.t.Fatal(err)
	}
	return n
}

func (s *surveyMails) setReminders(active bool) {
	s.t.Helper()
	s.sven.mustDo(http.StatusOK, "PUT", surveyPath(s.survey, "/automatic-reminders"), api.AutomaticRemindersRequest{Version: s.reload().Version, Active: active}, &s.survey)
}

func startedWithMails(t *testing.T) *surveyMails {
	t.Helper()
	s := newSurveyMails(t)
	s.prepareMailbox()
	s.start(http.StatusOK)
	s.work()
	s.received(2)
	return s
}

func TestRemindersGoOutByThemselves(t *testing.T) {
	s := newSurveyMails(t)
	s.prepareMailbox()
	if p := s.preview(); len(p.ReminderDays) != 2 || !strings.Contains(p.ReminderText, "denk an die Teilnahme") {
		t.Errorf("the reminders are missing in the preview: %+v", p)
	}
	s.start(http.StatusOK)
	s.work()
	s.received(2)
	started := s.reload()
	if started.AutomaticReminders == nil || !*started.AutomaticReminders || started.NextReminder == nil {
		t.Fatalf("no reminders are planned: %+v", started)
	}

	s.later(2)
	s.remindAt(9)
	s.later(1)
	s.remindAt(7)
	s.remindAt(20)
	if s.reminders() != 0 {
		t.Fatal("a reminder went out too early or at night")
	}
	if due := s.reload().DueReminder; due != nil {
		t.Error("the responsible person is asked to remind although the app does")
	}
	s.sven.expectError(http.StatusConflict, "conflict", "POST", surveyPath(s.survey, "/reminders"), api.RecordSurveyReminderRequest{Number: 1})

	s.env.client().mustDo(http.StatusNoContent, "POST", publicPath(s.tenant, "/response"),
		answer(*s.distribution().Token, "Mia Fantasie", "mia@example.org", runningSurvey{Survey: s.survey}.option(0)), nil)
	s.remindAt(9)
	s.remindAt(9)
	if s.reminders() != 1 || auditCount(s.env, "survey.reminded_automatically") != 1 {
		t.Error("the reminder did not go out exactly once")
	}
	s.work()
	if got := s.received(1); !strings.Contains(got["petra@example.org"], "Teilnahme für Lea Fantasie") || !strings.Contains(got["petra@example.org"], "/umfrage/") {
		t.Errorf("unexpected reminder: %q", got)
	}
	if m := s.invitationOf("Lea"); m.Status != api.MailStatusSent || m.Reminder == nil || *m.Reminder != 1 {
		t.Errorf("unexpected mail to Lea: %+v", m)
	}
	if m := s.invitationOf("Mia"); m.Reminder != nil {
		t.Errorf("Mia was reminded although she answered: %+v", m)
	}
	if last := s.reload().LastReminder; last == nil || last.Number != 1 {
		t.Errorf("unexpected last reminder: %+v", last)
	}

	s.later(3)
	s.remindAt(9)
	s.later(3)
	s.remindAt(9)
	if s.reminders() != 2 || s.reload().NextReminder != nil {
		t.Error("there must be exactly two reminders")
	}
}

func TestRemindersCanBeStopped(t *testing.T) {
	s := startedWithMails(t)
	path := surveyPath(s.survey, "/automatic-reminders")
	s.setReminders(false)
	s.sven.expectError(http.StatusConflict, "outdated", "PUT", path, api.AutomaticRemindersRequest{Version: 1, Active: true})
	s.later(3)
	s.remindAt(9)
	if stopped := s.reload(); s.reminders() != 0 || stopped.NextReminder != nil || stopped.DueReminder == nil {
		t.Errorf("the reminders were not handed over: %+v", stopped)
	}

	s.setReminders(true)
	s.remindAt(9)
	s.setReminders(false)
	if s.reminders() != 1 || auditCount(s.env, "survey.reminders_stopped") != 2 || auditCount(s.env, "survey.reminders_resumed") != 1 {
		t.Error("unexpected reminders or log")
	}
	s.work()
	if m := s.invitationOf("Mia"); m.Status != api.MailStatusDropped || *m.Reason != api.NotNeeded {
		t.Errorf("a stopped reminder went out: %+v", m)
	}
	s.later(20)
	s.sven.expectError(http.StatusConflict, "conflict", "PUT", path, api.AutomaticRemindersRequest{Version: s.reload().Version, Active: true})
}

func TestRemindersWaitForTheMailboxAndEarlierMails(t *testing.T) {
	s := startedWithMails(t)
	s.later(4)
	s.admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(1, "neu"), nil)
	s.remindAt(9)
	if s.reminders() != 0 || !s.distribution().MailsPaused {
		t.Error("nobody learns that the reminder has to wait")
	}
	s.admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)
	<-s.mails
	if _, err := s.owner.Exec(context.Background(), "UPDATE mail_messages SET settled_at = now() WHERE id = $1", s.invitationOf("Mia").Id); err != nil {
		t.Fatal(err)
	}
	s.remindAt(9)
	if s.reminders() != 0 {
		t.Error("someone gets an invitation and a reminder on the same day")
	}
	s.later(1)
	s.remindAt(9)
	if s.reminders() != 1 {
		t.Error("the reminder was not made up for")
	}
}

func TestSurveysWithoutMailsAreNotReminded(t *testing.T) {
	s := newSurveyMails(t)
	s.prepareMailbox()
	s.sven.mustDo(http.StatusOK, "POST", surveyPath(s.survey, "/start"), startIn(t, 1, 14), &s.survey)
	s.later(3)
	s.remindAt(9)
	if r := s.reload(); s.reminders() != 0 || r.DueReminder == nil || r.AutomaticReminders != nil {
		t.Errorf("unexpected reminders: %+v", r)
	}
	s.sven.expectError(http.StatusConflict, "conflict", "PUT", surveyPath(s.survey, "/automatic-reminders"), api.AutomaticRemindersRequest{Version: s.survey.Version, Active: true})
}

func TestRemindersBelongToTheResponsiblePerson(t *testing.T) {
	s := startedWithMails(t)
	berta, _ := signIn(s.admin, "berta", notAdmin)
	foreign := addTenant(s.env, "Fremd", adminID(s.admin), isAdmin)
	path, body := "/automatic-reminders", api.AutomaticRemindersRequest{Version: s.reload().Version}
	for _, c := range []*client{s.admin, berta} {
		c.expectError(http.StatusNotFound, "not_found", "PUT", surveyPath(s.survey, path), body)
	}
	s.sven.expectError(http.StatusForbidden, "forbidden", "PUT", tenantPath(foreign, "surveys/"+s.survey.Id.String()+path), body)
	s.sven.mustDo(http.StatusOK, "PUT", surveyPath(s.survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: s.survey.Version, UserIds: []int64{adminID(s.admin)}}, &s.survey)
	body.Version = s.survey.Version
	s.admin.expectError(http.StatusForbidden, "forbidden", "PUT", surveyPath(s.survey, path), body)

	s.later(3)
	switchSurveys(s.admin, false)
	s.remindAt(9)
	if s.reminders() != 0 {
		t.Error("an app function that is switched off reminds people")
	}
}
