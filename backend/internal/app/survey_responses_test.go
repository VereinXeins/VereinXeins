package app_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type runningSurvey struct {
	api.Survey
	admin, sven *client
	// tokens by first name of the member
	tokens map[string]string
}

// startSurvey runs a survey for Mia and Paul, with Sven as the responsible person.
func startSurvey(t *testing.T, e *env, change func(*api.SurveyInput)) runningSurvey {
	t.Helper()
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	createMember(admin, "Mia", "passive")
	createMember(admin, "Paul", "active_adult")
	s := runningSurvey{admin: admin, sven: signInWith(admin, "sven", "sports"), tokens: map[string]string{}}
	in := surveyInput("Feier", "sports")
	if change != nil {
		change(&in)
	}
	s.Survey = createSurvey(s.sven, in)
	s.sven.mustDo(http.StatusOK, "POST", surveyPath(s.Survey, "/start"), startIn(t, 1, 14), &s.Survey)
	for _, i := range invitations(s) {
		first, _, _ := strings.Cut(i.Name, " ")
		s.tokens[first] = i.Token
	}
	return s
}

func invitations(s runningSurvey) []api.SurveyInvitation {
	s.sven.env.t.Helper()
	var list api.SurveyInvitations
	s.sven.mustDo(http.StatusOK, "GET", surveyPath(s.Survey, "/invitations"), nil, &list)
	return list.Open
}

func results(c *client, s api.Survey) api.SurveyResults {
	c.env.t.Helper()
	var r api.SurveyResults
	c.mustDo(http.StatusOK, "GET", surveyPath(s, "/results"), nil, &r)
	return r
}

// daysLater moves the survey into the past instead of the clock into the future.
func daysLater(e *env, s api.Survey, days int) {
	e.t.Helper()
	if _, err := e.owner.Exec(context.Background(), `UPDATE surveys.surveys
		SET started_at = started_at - make_interval(days => $2), deadline = deadline - $2::integer WHERE id = $1`, s.Id, days); err != nil {
		e.t.Fatal(err)
	}
	if _, err := e.owner.Exec(context.Background(), `UPDATE surveys.reminders
		SET sent_at = sent_at - make_interval(days => $2) WHERE survey_id = $1`, s.Id, days); err != nil {
		e.t.Fatal(err)
	}
}

func publicPath(tenant uuid.UUID, rest string) string {
	return "/api/public/tenants/" + tenant.String() + "/survey" + rest
}

func answer(token string, options ...uuid.UUID) api.AnswerSurveyRequest {
	return api.AnswerSurveyRequest{Token: token, OptionIds: options}
}

func TestMembersAnswerOnceWithoutAnAccount(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	open, respond := publicPath(e.tenant, ""), publicPath(e.tenant, "/response")
	yes, no := s.Options[0].Id, s.Options[1].Id

	var seen api.PublicSurvey
	visitor.mustDo(http.StatusOK, "POST", open, api.SurveyTokenRequest{Token: s.tokens["Mia"]}, &seen)
	if seen.Name != "Feier" || len(seen.Options) != 2 || seen.Closed || seen.OwnOptionIds != nil {
		t.Fatalf("unexpected survey: %+v", seen)
	}
	visitor.expectError(http.StatusBadRequest, "invalid", "POST", respond, answer(s.tokens["Mia"], yes, no))
	visitor.expectError(http.StatusBadRequest, "invalid", "POST", respond, answer(s.tokens["Mia"], uuid.New()))
	visitor.expectError(http.StatusBadRequest, "invalid", "POST", respond, answer(s.tokens["Mia"], []uuid.UUID{}...))

	visitor.mustDo(http.StatusOK, "POST", respond, answer(s.tokens["Mia"], no, no), &seen)
	if seen.OwnOptionIds == nil || !slices.Equal(*seen.OwnOptionIds, []uuid.UUID{no}) {
		t.Errorf("own answer = %v", seen.OwnOptionIds)
	}
	visitor.expectError(http.StatusConflict, "conflict", "POST", respond, answer(s.tokens["Mia"], yes))

	r := results(s.sven, s.Survey)
	if r.Options[0].Count != 0 || r.Options[1].Count != 1 || len(r.Answers) != 1 || r.Answers[0].Name != "Mia Fantasie" || r.Missing != nil {
		t.Errorf("results = %+v", r)
	}
	if left := invitations(s); len(left) != 1 || left[0].Name != "Paul Fantasie" {
		t.Errorf("open invitations = %+v", left)
	}
	if list := listSurveys(s.sven); list[0].Participants != 2 || list[0].Responded != 1 {
		t.Errorf("survey = %+v", list[0])
	}

	var stored string
	if err := e.owner.QueryRow(context.Background(),
		"SELECT coalesce(actor_id::text, '-') || entity_ref || details::text FROM audit_log WHERE action = 'survey.answered'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if stored != "-"+s.Id.String()+"{}" {
		t.Errorf("audit entry = %s", stored)
	}
}

func TestMultipleChoiceAcceptsSeveralOptionsOfTheSameSurvey(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.MultipleChoice = true })
	other := createSurvey(s.sven, surveyInput("Andere", "sports"))
	respond := publicPath(e.tenant, "/response")
	visitor := e.client()

	visitor.expectError(http.StatusBadRequest, "invalid", "POST", respond, answer(s.tokens["Mia"], s.Options[0].Id, other.Options[0].Id))
	visitor.mustDo(http.StatusOK, "POST", respond, answer(s.tokens["Mia"], s.Options[1].Id, s.Options[0].Id), nil)
	if r := results(s.sven, s.Survey); r.Options[0].Count != 1 || r.Options[1].Count != 1 || len(r.Answers) != 1 {
		t.Errorf("results = %+v", r)
	}
}

func TestParallelAnswersCountOnce(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	respond := func(option uuid.UUID) func() int {
		return func() int {
			return visitor.do("POST", publicPath(e.tenant, "/response"), answer(s.tokens["Mia"], option), nil)
		}
	}
	got := inParallel(e, "SELECT 1 FROM surveys.participants WHERE $1::bigint > 0 FOR UPDATE", 1, respond(s.Options[0].Id), respond(s.Options[1].Id))
	if !slices.Equal(got, []int{http.StatusOK, http.StatusConflict}) {
		t.Errorf("statuses %v, want one 200 and one 409", got)
	}
	if r := results(s.sven, s.Survey); r.Options[0].Count+r.Options[1].Count != 1 {
		t.Errorf("results = %+v", r)
	}
	if n := auditCount(e, "survey.answered"); n != 1 {
		t.Errorf("answer was recorded %d times", n)
	}
}

func TestNoAnswersAfterTheDeadline(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	daysLater(e, s.Survey, 14)
	visitor.mustDo(http.StatusOK, "POST", publicPath(e.tenant, "/response"), answer(s.tokens["Mia"], s.Options[0].Id), nil)
	daysLater(e, s.Survey, 1)
	visitor.expectError(http.StatusConflict, "conflict", "POST", publicPath(e.tenant, "/response"), answer(s.tokens["Paul"], s.Options[0].Id))
	var seen api.PublicSurvey
	visitor.mustDo(http.StatusOK, "POST", publicPath(e.tenant, ""), api.SurveyTokenRequest{Token: s.tokens["Paul"]}, &seen)
	if !seen.Closed {
		t.Error("the survey is still open")
	}
	s.sven.expectError(http.StatusConflict, "conflict", "GET", surveyPath(s.Survey, "/invitations"), nil)
	if r := results(s.sven, s.Survey); len(r.Answers) != 1 || r.Missing != nil {
		t.Errorf("results = %+v", r)
	}
}

func TestInvalidLinksAllLookTheSame(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	token := api.SurveyTokenRequest{Token: s.tokens["Mia"]}
	second := addTenant(e, "Zweitverein", adminID(s.admin), api.Admin)
	s.admin.mustDo(http.StatusOK, "PUT", tenantPath(second, "modules/surveys"), api.UpdateModuleRequest{Enabled: true}, nil)

	expectInvalid := func(name string, tenant uuid.UUID, token api.SurveyTokenRequest) {
		t.Helper()
		for path, body := range map[string]any{"": token, "/response": answer(token.Token, s.Options[0].Id)} {
			var got api.Error
			if status := visitor.do("POST", publicPath(tenant, path), body, &got); status != http.StatusNotFound || got.Message != "Dieser Link ist nicht gültig." {
				t.Errorf("%s: %d %+v", name, status, got)
			}
		}
	}
	expectInvalid("wrong token", e.tenant, api.SurveyTokenRequest{Token: strings.Repeat("A", 43)})
	expectInvalid("broken token", e.tenant, api.SurveyTokenRequest{Token: "%%%"})
	expectInvalid("empty token", e.tenant, api.SurveyTokenRequest{})
	expectInvalid("long token", e.tenant, api.SurveyTokenRequest{Token: strings.Repeat("A", 500)})
	expectInvalid("other tenant", second, token)
	expectInvalid("unknown tenant", uuid.New(), token)
	switchSurveys(s.admin, false)
	expectInvalid("module off", e.tenant, token)
	switchSurveys(s.admin, true)
	if _, err := e.owner.Exec(context.Background(), "UPDATE tenants SET active = false WHERE id = $1", e.tenant); err != nil {
		t.Fatal(err)
	}
	expectInvalid("suspended tenant", e.tenant, token)
}

func TestAnswersWaitForASuspensionInProgress(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	for name, sql := range map[string]string{
		"tenant suspended": "UPDATE tenants SET active = false WHERE id = (SELECT tenant_id FROM memberships WHERE user_id = $1)",
		"module off":       "UPDATE tenant_modules SET enabled = false WHERE tenant_id = (SELECT tenant_id FROM memberships WHERE user_id = $1)",
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := e.owner.Exec(context.Background(), "WITH t AS (UPDATE tenants SET active = true) UPDATE tenant_modules SET enabled = true"); err != nil {
				t.Fatal(err)
			}
			got := inParallel(e, sql, s.Responsible.Id, func() int {
				return visitor.do("POST", publicPath(e.tenant, "/response"), answer(s.tokens["Mia"], s.Options[0].Id), nil)
			})
			if !slices.Equal(got, []int{http.StatusNotFound}) {
				t.Errorf("status %v, want 404", got)
			}
		})
	}
	if n := auditCount(e, "survey.answered"); n != 0 {
		t.Errorf("%d answers were stored", n)
	}
}

func TestLinksAndResultsNeedAccess(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	sara := signInWith(s.admin, "sara", "sports")
	zoe, zoeUser := signIn(s.admin, "zoe", api.Contributor)
	reminder := api.RecordSurveyReminderRequest{Number: 1}
	s.sven.mustDo(http.StatusOK, "PUT", surveyPath(s.Survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: s.Version, UserIds: []int64{zoeUser.Id}}, nil)
	daysLater(e, s.Survey, 3)

	for name, c := range map[string]*client{"admin": s.admin, "same department": sara} {
		t.Run(name, func(*testing.T) {
			c.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.Survey, "/invitations"), nil)
			c.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.Survey, "/results"), nil)
			c.expectError(http.StatusNotFound, "not_found", "POST", surveyPath(s.Survey, "/reminders"), reminder)
		})
	}
	results(zoe, s.Survey)
	zoe.expectError(http.StatusForbidden, "forbidden", "GET", surveyPath(s.Survey, "/invitations"), nil)
	zoe.expectError(http.StatusForbidden, "forbidden", "POST", surveyPath(s.Survey, "/reminders"), reminder)

	first := e.tenant
	e.tenant = addTenant(e, "Zweitverein", s.Responsible.Id, api.Admin)
	switchSurveys(s.sven, true)
	for _, rest := range []string{"/invitations", "/results"} {
		s.sven.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.Survey, rest), nil)
	}
	s.sven.expectError(http.StatusNotFound, "not_found", "POST", surveyPath(s.Survey, "/reminders"), reminder)
	e.tenant = first
	switchSurveys(s.admin, false)
	s.sven.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.Survey, "/invitations"), nil)
	s.sven.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.Survey, "/results"), nil)
	s.sven.expectError(http.StatusNotFound, "not_found", "POST", surveyPath(s.Survey, "/reminders"), reminder)
}

func TestDraftsHaveNoLinksOrResults(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	draft := createSurvey(sven, surveyInput("Feier", "sports"))
	sven.expectError(http.StatusConflict, "conflict", "GET", surveyPath(draft, "/invitations"), nil)
	sven.expectError(http.StatusConflict, "conflict", "GET", surveyPath(draft, "/results"), nil)
	sven.expectError(http.StatusConflict, "conflict", "POST", surveyPath(draft, "/reminders"), api.RecordSurveyReminderRequest{Number: 1})
}

func TestRemindersAreRecordedWhenDue(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	path := surveyPath(s.Survey, "/reminders")
	remind := func(number int) api.RecordSurveyReminderRequest {
		return api.RecordSurveyReminderRequest{Number: number}
	}

	s.sven.expectError(http.StatusConflict, "conflict", "POST", path, remind(1))
	daysLater(e, s.Survey, 3)
	if due := listSurveys(s.sven)[0].DueReminder; due == nil || *due != 1 {
		t.Fatalf("due reminder = %v, want 1", due)
	}
	s.sven.expectError(http.StatusConflict, "conflict", "POST", path, remind(2))
	var after api.Survey
	s.sven.mustDo(http.StatusOK, "POST", path, remind(1), &after)
	if after.DueReminder != nil {
		t.Errorf("due reminder = %d after recording it", *after.DueReminder)
	}
	s.sven.expectError(http.StatusConflict, "conflict", "POST", path, remind(1))
	daysLater(e, s.Survey, 3)
	s.sven.mustDo(http.StatusOK, "POST", path, remind(2), nil)
	if n := auditCount(e, "survey.reminded"); n != 2 {
		t.Errorf("%d reminders recorded, want 2", n)
	}
}

func TestNoReminderIfEveryoneAnswered(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	for _, token := range s.tokens {
		e.client().mustDo(http.StatusOK, "POST", publicPath(e.tenant, "/response"), answer(token, s.Options[0].Id), nil)
	}
	daysLater(e, s.Survey, 3)
	if due := listSurveys(s.sven)[0].DueReminder; due != nil {
		t.Errorf("reminder %d is due", *due)
	}
}

func TestMissingPeopleOfMandatorySurveys(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.Mandatory = true })
	e.client().mustDo(http.StatusOK, "POST", publicPath(e.tenant, "/response"), answer(s.tokens["Mia"], s.Options[0].Id), nil)

	// Later changes to a member must not change who was asked.
	for _, m := range listMembers(s.admin) {
		changed := updateOf(m)
		changed.Active, changed.TargetGroups = false, []api.TargetGroup{}
		s.admin.mustDo(http.StatusOK, "PUT", "/t/members/"+m.Id.String(), changed, nil)
	}
	daysLater(e, s.Survey, 12)
	if r := results(s.sven, s.Survey); r.Missing != nil {
		t.Errorf("missing = %v two days before the deadline", *r.Missing)
	}
	daysLater(e, s.Survey, 1)
	r := results(s.sven, s.Survey)
	if r.Missing == nil || !slices.Equal(*r.Missing, []string{"Paul Fantasie"}) || len(r.Answers) != 1 {
		t.Errorf("results = %+v", r)
	}
}
