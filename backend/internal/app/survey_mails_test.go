package app_test

import (
	"context"
	"io"
	"log/slog"
	"mime/quotedprintable"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
)

type surveyMails struct {
	*env
	options     app.Options
	mails       <-chan string
	admin, sven *client
	survey      api.Survey
}

// newSurveyMails prepares a draft for Mia, her sister Lea with the same parent, and Paul without an address.
func newSurveyMails(t *testing.T) *surveyMails {
	t.Helper()
	sandbox, mails := startSandbox(t)
	options := app.Options{SessionTTL: time.Hour, PublicURL: "https://app.example/", Mail: mail.Options{Key: mailKey, Sandbox: sandbox, AllRecipients: true}}
	e := newEnvWith(t, options)
	s := &surveyMails{env: e, options: options, mails: mails, admin: setupAdmin(t, e)}
	switchSurveys(s.admin, true)
	createMemberWithEmail(s.admin, "Mia", "mia@example.org", "passive")
	parent, email := "Petra Fantasie", "petra@example.org"
	s.admin.mustDo(http.StatusCreated, "POST", "/t/members", api.CreateMemberRequest{
		FirstName: "Lea", LastName: "Fantasie", GuardianName: &parent, Email: &email, TargetGroups: []api.TargetGroup{"active_youth"},
	}, nil)
	createMember(s.admin, "Paul", "passive")
	s.sven = signInWith(s.admin, "sven", "sports")
	in := surveyInput("Feier", "sports")
	in.TargetGroups = []api.TargetGroup{"passive", "active_youth"}
	s.survey = createSurvey(s.sven, in)
	return s
}

func (s *surveyMails) prepareMailbox() {
	s.t.Helper()
	s.admin.mustDo(http.StatusOK, "PUT", "/t/channels/email", channelInput(1, true, ""), nil)
	s.admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, "geheim"), nil)
	s.admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)
	<-s.mails
}

func (s *surveyMails) preview() (out api.SurveyInvitation) {
	s.t.Helper()
	s.sven.mustDo(http.StatusOK, "GET", surveyPath(s.survey, "/invitation?deadline=2027-03-15"), nil, &out)
	return out
}

func (s *surveyMails) start(status int) {
	s.t.Helper()
	in := startIn(s.t, 1, 14)
	in.SendMails = new(true)
	if status == http.StatusOK {
		s.sven.mustDo(status, "POST", surveyPath(s.survey, "/start"), in, &s.survey)
	} else {
		s.sven.expectError(status, "conflict", "POST", surveyPath(s.survey, "/start"), in)
	}
}

func (s *surveyMails) distribution() (out api.SurveyDistribution) {
	s.t.Helper()
	s.sven.mustDo(http.StatusOK, "GET", surveyPath(s.survey, "/distribution"), nil, &out)
	return out
}

func (s *surveyMails) invitationOf(name string) *api.SurveyMail {
	s.t.Helper()
	people := s.distribution().Recipients
	return people[slices.IndexFunc(people, func(r api.SurveyRecipient) bool { return strings.HasPrefix(r.Name, name) })].Invitation
}

// work lets the queue run until no mail is waiting any more.
func (s *surveyMails) work() {
	s.t.Helper()
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.New(s.app, logger)
	if err != nil {
		s.t.Fatal(err)
	}
	if _, err := app.NewHTTPHandler(s.app, logger, queue, s.options); err != nil {
		s.t.Fatal(err)
	}
	if err := queue.Start(ctx); err != nil {
		s.t.Fatal(err)
	}
	defer func() { _ = queue.Stop(ctx) }()
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(50 * time.Millisecond) {
		var waiting int
		if err := s.owner.QueryRow(ctx, "SELECT count(*) FROM mail_messages WHERE status = 'waiting'").Scan(&waiting); err != nil {
			s.t.Fatal(err)
		}
		if waiting == 0 {
			return
		}
		if time.Now().After(deadline) {
			s.t.Fatalf("%d mails are still waiting", waiting)
		}
	}
}

// received returns the text of the next mail to an address.
func (s *surveyMails) received(n int) map[string]string {
	s.t.Helper()
	out := map[string]string{}
	for range n {
		raw := <-s.mails
		_, to, _ := strings.Cut(raw, "RCPT TO:<")
		to, _, _ = strings.Cut(to, ">")
		_, body, _ := strings.Cut(raw, "\r\n\r\n")
		text, err := io.ReadAll(quotedprintable.NewReader(strings.NewReader(body)))
		if err != nil {
			s.t.Fatal(err)
		}
		out[to] = strings.ReplaceAll(string(text), "\r\n", "\n")
	}
	return out
}

func TestSurveyInvitationsGoOutByMail(t *testing.T) {
	s := newSurveyMails(t)
	if p := s.preview(); p.Ready || p.Text != "" {
		t.Errorf("mails are offered without a mailbox: %+v", p)
	}
	s.start(http.StatusConflict)
	s.prepareMailbox()

	p := s.preview()
	if !p.Ready || p.Reached != 2 || p.Subject != "Umfrage: Feier" || !strings.Contains(p.Text, "bis 15.03.2027") || strings.Contains(p.Text, "Vorname") {
		t.Errorf("unexpected preview: %+v", p)
	}
	if !slices.Equal(p.Unreached, []api.UnreachedPeople{{Reason: api.NoAddress, Count: 1}}) {
		t.Errorf("unexpected people without a mail: %+v", p.Unreached)
	}

	s.start(http.StatusOK)
	s.sven.expectError(http.StatusConflict, "conflict", "GET", surveyPath(s.survey, "/invitation?deadline=2027-03-15"), nil)
	if m := s.invitationOf("Mia"); m == nil || m.Status != api.MailStatusWaiting {
		t.Errorf("the invitation is not waiting: %+v", m)
	}
	s.work()
	got := s.received(2)
	link := "https://app.example/umfrage/" + s.tenant.String() + "#" + *s.distribution().Token
	for address, want := range map[string][]string{
		"mia@example.org":   {"Hallo Mia,", "Umfrage „Feier“", link, "\nMia Fantasie\nmia@example.org\n"},
		"petra@example.org": {"Hallo Petra Fantasie,", "für Lea Fantasie", link, "\nLea Fantasie\npetra@example.org\n"},
	} {
		for _, part := range want {
			if !strings.Contains(got[address], part) {
				t.Errorf("%q is missing in the mail to %s:\n%s", part, address, got[address])
			}
		}
	}
	if m := s.invitationOf("Mia"); m.Status != api.MailStatusSent || m.SettledAt == nil || m.Reason != nil {
		t.Errorf("unexpected invitation of Mia: %+v", m)
	}
	if m := s.invitationOf("Paul"); m.Status != api.MailStatusDropped || *m.Reason != api.NoAddress {
		t.Errorf("unexpected invitation of Paul: %+v", m)
	}
}

func TestSurveyCanStartWithoutMails(t *testing.T) {
	s := newSurveyMails(t)
	s.prepareMailbox()
	s.sven.mustDo(http.StatusOK, "POST", surveyPath(s.survey, "/start"), startIn(t, 1, 14), &s.survey)
	if d := s.distribution(); d.MailsPaused || d.Recipients[0].Invitation != nil {
		t.Errorf("people were invited: %+v", d)
	}
}

func TestInvitationsAreSentAgain(t *testing.T) {
	s := newSurveyMails(t)
	s.prepareMailbox()
	s.start(http.StatusOK)
	s.work()
	s.received(2)
	paul, mia := s.invitationOf("Paul").Id, s.invitationOf("Mia").Id
	repeat := func(ids ...uuid.UUID) api.RepeatSurveyMailsRequest { return api.RepeatSurveyMailsRequest{MailIds: ids} }
	path := surveyPath(s.survey, "/mails/repeat")

	s.sven.mustDo(http.StatusNoContent, "POST", path, repeat(mia, uuid.New()), nil)
	if s.invitationOf("Mia").Status != api.MailStatusSent || auditCount(s.env, "survey.mails_repeated") != 0 {
		t.Error("a mail that went out was repeated")
	}
	if _, err := s.owner.Exec(context.Background(), "UPDATE members SET email = 'paul@example.org' WHERE first_name = 'Paul'"); err != nil {
		t.Fatal(err)
	}
	s.sven.mustDo(http.StatusNoContent, "POST", path, repeat(paul, mia), nil)
	if auditCount(s.env, "survey.mails_repeated") != 1 {
		t.Error("the repetition is not in the log")
	}
	s.work()
	if got := s.received(1); got["paul@example.org"] == "" || s.invitationOf("Paul").Status != api.MailStatusSent {
		t.Errorf("Paul got no mail: %q", got)
	}

	s.admin.mustDo(http.StatusNoContent, "DELETE", "/t/mailbox", nil, nil)
	s.sven.expectError(http.StatusConflict, "conflict", "POST", path, repeat(paul))
	daysLater(s.env, s.survey, 20)
	s.sven.expectError(http.StatusConflict, "conflict", "POST", path, repeat(paul))
}

func TestInvitationsWaitForTheMailbox(t *testing.T) {
	s := newSurveyMails(t)
	s.prepareMailbox()
	s.start(http.StatusOK)
	changed := mailboxInput(1, "neu")
	s.admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", changed, nil)
	if !s.distribution().MailsPaused {
		t.Error("nobody learns that the mails are waiting")
	}

	s.sven.env.client().mustDo(http.StatusNoContent, "POST", "/api/public/tenants/"+s.tenant.String()+"/survey/response",
		answer(*s.distribution().Token, "Mia Fantasie", "mia@example.org", runningSurvey{Survey: s.survey}.option(0)), nil)
	s.admin.mustDo(http.StatusOK, "POST", "/t/mailbox/test", nil, nil)
	<-s.mails
	s.work()
	if got := s.received(1); got["petra@example.org"] == "" {
		t.Errorf("wrong mails: %q", got)
	}
	if m := s.invitationOf("Mia"); m.Status != api.MailStatusDropped || *m.Reason != api.NotNeeded {
		t.Errorf("Mia has answered already: %+v", m)
	}
}

func TestSurveyMailsBelongToTheResponsiblePerson(t *testing.T) {
	s := newSurveyMails(t)
	s.prepareMailbox()
	berta, _ := signIn(s.admin, "berta", api.Contributor)
	foreign := addTenant(s.env, "Fremd", adminID(s.admin), api.Admin)
	preview, path := "/invitation?deadline=2027-03-15", "/mails/repeat"
	body := api.RepeatSurveyMailsRequest{MailIds: []uuid.UUID{uuid.New()}}
	for _, c := range []*client{s.admin, berta} {
		c.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.survey, preview), nil)
		c.expectError(http.StatusNotFound, "not_found", "POST", surveyPath(s.survey, path), body)
	}
	s.sven.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(foreign, "surveys/"+s.survey.Id.String()+preview), nil)
	s.sven.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(foreign, "surveys/"+s.survey.Id.String()+path), body)
	s.env.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", surveyPath(s.survey, preview), nil)

	s.start(http.StatusOK)
	s.sven.mustDo(http.StatusOK, "PUT", surveyPath(s.survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: s.survey.Version, UserIds: []int64{adminID(s.admin)}}, nil)
	s.admin.expectError(http.StatusForbidden, "forbidden", "POST", surveyPath(s.survey, path), body)
}
