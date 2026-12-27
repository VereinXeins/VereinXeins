package app_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

type runningSurvey struct {
	api.Survey
	admin, sven *client
	token       string
}

// startSurvey runs a survey for Mia and Paul, with Sven as the responsible person.
func startSurvey(t *testing.T, e *env, change func(*api.SurveyInput)) runningSurvey {
	t.Helper()
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	createMemberWithEmail(admin, "Mia", "mia@example.org", "passive")
	createMemberWithEmail(admin, "Paul", "paul@example.org", "active_adult")
	s := runningSurvey{admin: admin, sven: signInWith(admin, "sven", "sports")}
	in := surveyInput("Feier", "sports")
	if change != nil {
		change(&in)
	}
	s.Survey = createSurvey(s.sven, in)
	s.sven.mustDo(http.StatusOK, "POST", surveyPath(s.Survey, "/start"), startIn(t, 1, 14), &s.Survey)
	s.token = *distribution(s).Token
	return s
}

func createMemberWithEmail(c *client, first, email string, groups ...api.TargetGroup) {
	c.env.t.Helper()
	c.mustDo(http.StatusCreated, "POST", "/t/members", api.CreateMemberRequest{FirstName: first, LastName: "Fantasie", Email: &email, TargetGroups: groups}, nil)
}

func distribution(s runningSurvey) api.SurveyDistribution {
	s.sven.env.t.Helper()
	var d api.SurveyDistribution
	s.sven.mustDo(http.StatusOK, "GET", surveyPath(s.Survey, "/distribution"), nil, &d)
	return d
}

func (s runningSurvey) participant(name string) api.SurveyRecipient {
	s.sven.env.t.Helper()
	for _, r := range distribution(s).Recipients {
		if r.Name == name {
			return r
		}
	}
	s.sven.env.t.Fatalf("%s is not asked", name)
	return api.SurveyRecipient{}
}

func (s runningSurvey) assign(answer api.SurveyAnswer, participant *uuid.UUID) {
	s.sven.env.t.Helper()
	version := results(s.sven, s.Survey).Version
	s.sven.mustDo(http.StatusOK, "PUT", assignPath(s.Survey, answer), api.AssignSurveyAnswerRequest{Version: version, ParticipantId: participant}, nil)
}

func assignPath(s api.Survey, answer api.SurveyAnswer) string {
	return surveyPath(s, "/answers/"+answer.Id.String()+"/member")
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
	for _, sql := range []string{
		"UPDATE surveys.surveys SET started_at = started_at - make_interval(days => $2), deadline = deadline - $2::integer WHERE id = $1",
		"UPDATE surveys.reminders SET sent_at = sent_at - make_interval(days => $2) WHERE survey_id = $1",
	} {
		if _, err := e.owner.Exec(context.Background(), sql, s.Id, days); err != nil {
			e.t.Fatal(err)
		}
	}
}

func publicPath(tenant uuid.UUID, rest string) string {
	return "/api/public/tenants/" + tenant.String() + "/survey" + rest
}

func answer(token, name, email string, options ...uuid.UUID) api.AnswerSurveyRequest {
	return api.AnswerSurveyRequest{Token: token, Name: &name, Email: &email, OptionIds: options}
}

func (s runningSurvey) answer(name, email string, options ...uuid.UUID) {
	s.sven.env.t.Helper()
	e := s.sven.env
	e.client().mustDo(http.StatusNoContent, "POST", publicPath(e.tenant, "/response"), answer(s.token, name, email, options...), nil)
}

func TestAnswersAreMatchedByNameAndEmail(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	yes, no := s.Options[0].Id, s.Options[1].Id
	var seen api.PublicSurvey
	e.client().mustDo(http.StatusOK, "POST", publicPath(e.tenant, ""), api.SurveyTokenRequest{Token: s.token}, &seen)
	if seen.Name != "Feier" || len(seen.Options) != 2 || seen.Closed || seen.Anonymous {
		t.Fatalf("unexpected survey: %+v", seen)
	}

	s.answer(" mia  FANTASIE ", "Mia@Example.org", yes)
	s.answer("Paul Fantasie", "mia@example.org", no)
	s.answer("Fremde Person", "fremd@example.org", no)

	r := results(s.sven, s.Survey)
	if r.Counted != 3 || r.Options[0].Count != 1 || r.Options[1].Count != 2 || len(r.Answers) != 3 || r.Missing != nil {
		t.Fatalf("results = %+v", r)
	}
	if m := r.Answers[0].Member; m == nil || m.Name != "Mia Fantasie" || r.Answers[0].Name != "mia  FANTASIE" {
		t.Errorf("first answer = %+v", r.Answers[0])
	}
	if r.Answers[1].Member != nil || r.Answers[2].Member != nil {
		t.Errorf("answers were matched by only a part: %+v", r.Answers[1:])
	}
	if !s.participant("Mia Fantasie").Answered || s.participant("Paul Fantasie").Answered {
		t.Errorf("recipients = %+v", distribution(s).Recipients)
	}
	if list := listSurveys(s.sven); list[0].Participants != 2 || list[0].Responded != 3 {
		t.Errorf("survey = %+v", list[0])
	}
}

func TestAmbiguousMatchesStayOpen(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	for range 2 {
		createMemberWithEmail(admin, "Mia", "familie@example.org", "passive")
	}
	createMemberWithEmail(admin, "Moritz", "familie@example.org", "passive")
	s := runningSurvey{admin: admin, sven: sven, Survey: createSurvey(sven, surveyInput("Feier", "sports"))}
	sven.mustDo(http.StatusOK, "POST", surveyPath(s.Survey, "/start"), startIn(t, 1, 14), &s.Survey)
	s.token = *distribution(s).Token

	s.answer("Mia Fantasie", "familie@example.org", s.Options[0].Id)
	s.answer("Moritz Fantasie", "familie@example.org", s.Options[0].Id)
	r := results(sven, s.Survey)
	if r.Answers[0].Member != nil || r.Answers[1].Member == nil || r.Answers[1].Member.Name != "Moritz Fantasie" {
		t.Errorf("answers = %+v", r.Answers)
	}
}

func TestFirstAnswerCountsWithoutTellingAnyone(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	yes, no := s.Options[0].Id, s.Options[1].Id
	for _, name := range []string{"Mia Fantasie", "Fremde Person"} {
		s.answer(name, "mia@example.org", yes)
		s.answer(name, "MIA@example.org", no)
	}
	r := results(s.sven, s.Survey)
	got := make([]bool, 0, 4)
	for _, a := range r.Answers {
		got = append(got, a.Counted)
	}
	if !slices.Equal(got, []bool{true, false, true, false}) || r.Counted != 2 || r.Options[0].Count != 2 || r.Options[1].Count != 0 {
		t.Errorf("results = %+v", r)
	}
}

func TestAnswersAreAssignedByHand(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	yes, no := s.Options[0].Id, s.Options[1].Id
	paul := s.participant("Paul Fantasie").ParticipantId
	s.answer("Paule Fantasie", "paul@example.org", yes)
	s.answer("Paul Fantasie", "paul@example.org", no)
	typo := results(s.sven, s.Survey).Answers[0]

	s.assign(typo, &paul)
	r := results(s.sven, s.Survey)
	if r.Counted != 1 || r.Options[0].Count != 1 || !r.Answers[0].Counted || r.Answers[1].Counted {
		t.Errorf("the first answer of Paul does not count: %+v", r)
	}
	s.assign(typo, &paul)
	if n := auditCount(e, "survey.answer_assigned"); n != 1 {
		t.Errorf("assignment was recorded %d times", n)
	}
	// The decision holds for later answers with the same typo.
	s.answer("Paule Fantasie", "paul@example.org", no)
	if m := results(s.sven, s.Survey).Answers[2].Member; m == nil || m.ParticipantId != paul {
		t.Errorf("later answer belongs to %+v", m)
	}
	s.assign(typo, nil)
	r = results(s.sven, s.Survey)
	if r.Answers[0].Member != nil || r.Answers[2].Member != nil || r.Counted != 2 {
		t.Errorf("results after removing the assignment = %+v", r)
	}

	// A removed assignment is a decision too: matching must not undo it.
	s.assign(results(s.sven, s.Survey).Answers[1], nil)
	s.answer("Paul Fantasie", "paul@example.org", yes)
	if m := results(s.sven, s.Survey).Answers[3].Member; m != nil {
		t.Errorf("answer was matched again to %+v", m)
	}

	path, unknown := assignPath(s.Survey, typo), uuid.New()
	version := listSurveys(s.sven)[0].Version
	s.sven.expectError(http.StatusBadRequest, "invalid", "PUT", path, api.AssignSurveyAnswerRequest{Version: version, ParticipantId: &unknown})
	s.sven.expectError(http.StatusConflict, "outdated", "PUT", path, api.AssignSurveyAnswerRequest{Version: 1, ParticipantId: &paul})
	typo.Id = unknown
	s.sven.expectError(http.StatusNotFound, "not_found", "PUT", assignPath(s.Survey, typo), api.AssignSurveyAnswerRequest{Version: version, ParticipantId: &paul})
}

func TestCorrectedContactDataAlsoMatchesEarlierAnswers(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	s.answer("Mia Fantasie", "neu@example.org", s.Options[0].Id)
	setEmail := func(email string) {
		t.Helper()
		for _, m := range listMembers(s.admin) {
			if m.FirstName == "Mia" {
				changed := updateOf(m)
				changed.Email = &email
				s.admin.mustDo(http.StatusOK, "PUT", "/t/members/"+m.Id.String(), changed, nil)
			}
		}
	}
	setEmail("neu@example.org")
	s.answer("Mia Fantasie", "neu@example.org", s.Options[1].Id)
	setEmail("nochmal@example.org")
	s.answer("Mia Fantasie", "neu@example.org", s.Options[1].Id)
	r := results(s.sven, s.Survey)
	for _, a := range r.Answers {
		if a.Member == nil || a.Member.Name != "Mia Fantasie" {
			t.Errorf("answer = %+v", a)
		}
	}
	if r.Counted != 1 || r.Options[0].Count != 1 {
		t.Errorf("results = %+v", r)
	}
}

func TestAnonymousSurveysShowOnlyCounts(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.Anonymous = true })
	visitor, respond := e.client(), publicPath(e.tenant, "/response")
	visitor.expectError(http.StatusBadRequest, "invalid", "POST", respond, answer(s.token, "Mia Fantasie", "mia@example.org", s.Options[0].Id))
	for range 2 {
		visitor.mustDo(http.StatusNoContent, "POST", respond, api.AnswerSurveyRequest{Token: s.token, OptionIds: []uuid.UUID{s.Options[0].Id}}, nil)
	}
	daysLater(e, s.Survey, 13)
	if r := results(s.sven, s.Survey); r.Counted != 2 || r.Options[0].Count != 2 || len(r.Answers) != 0 || r.Missing != nil {
		t.Errorf("results = %+v", r)
	}
	if s.participant("Mia Fantasie").Answered {
		t.Error("an anonymous answer was matched")
	}
	if due := listSurveys(s.sven)[0].DueReminder; due == nil {
		t.Error("no reminder is due")
	}
}

func TestAnswerInputIsValidated(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	other := createSurvey(s.sven, surveyInput("Andere", "sports"))
	yes, no := s.Options[0].Id, s.Options[1].Id
	for name, in := range map[string]api.AnswerSurveyRequest{
		"no name":                {Token: s.token, Email: answer("", "", "mia@example.org").Email, OptionIds: []uuid.UUID{yes}},
		"no e-mail address":      {Token: s.token, Name: answer("", "Mia", "").Name, OptionIds: []uuid.UUID{yes}},
		"blank name":             answer(s.token, " ", "mia@example.org", yes),
		"broken e-mail address":  answer(s.token, "Mia", "mia", yes),
		"two options":            answer(s.token, "Mia", "mia@example.org", yes, no),
		"unknown option":         answer(s.token, "Mia", "mia@example.org", uuid.New()),
		"option of other survey": answer(s.token, "Mia", "mia@example.org", other.Options[0].Id),
		"no option":              answer(s.token, "Mia", "mia@example.org", []uuid.UUID{}...),
	} {
		t.Run(name, func(t *testing.T) {
			e.client().expectError(http.StatusBadRequest, "invalid", "POST", publicPath(e.tenant, "/response"), in)
		})
	}
	if n := auditCount(e, "survey.answered"); n != 0 {
		t.Errorf("%d rejected answers were recorded", n)
	}
}

func TestMultipleChoiceAcceptsSeveralOptions(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.MultipleChoice = true })
	s.answer("Mia Fantasie", "mia@example.org", s.Options[1].Id, s.Options[0].Id, s.Options[0].Id)
	r := results(s.sven, s.Survey)
	if r.Options[0].Count != 1 || r.Options[1].Count != 1 || !slices.Equal(r.Answers[0].OptionIds, []uuid.UUID{s.Options[0].Id, s.Options[1].Id}) {
		t.Errorf("results = %+v", r)
	}
}

func TestAuditLogDoesNotTellWhoAnswered(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	s.answer("Mia Fantasie", "mia@example.org", s.Options[0].Id)
	paul := s.participant("Paul Fantasie").ParticipantId
	s.assign(results(s.sven, s.Survey).Answers[0], &paul)
	rows, err := e.owner.Query(context.Background(),
		"SELECT coalesce(actor_id::text, '-') || ' ' || entity_ref || details::text FROM audit_log WHERE action IN ('survey.answered', 'survey.answer_assigned') ORDER BY id")
	if err != nil {
		t.Fatal(err)
	}
	got, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"- " + s.Id.String() + "{}", fmt.Sprintf("%d %s{}", s.Responsible.Id, s.Id)}; !slices.Equal(got, want) {
		t.Errorf("entries = %v, want %v", got, want)
	}
}

func TestNoAnswersAfterTheDeadline(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	daysLater(e, s.Survey, 14)
	s.answer("Mia Fantasie", "mia@example.org", s.Options[0].Id)
	daysLater(e, s.Survey, 1)
	visitor.expectError(http.StatusConflict, "conflict", "POST", publicPath(e.tenant, "/response"), answer(s.token, "Paul Fantasie", "paul@example.org", s.Options[0].Id))
	var seen api.PublicSurvey
	visitor.mustDo(http.StatusOK, "POST", publicPath(e.tenant, ""), api.SurveyTokenRequest{Token: s.token}, &seen)
	if !seen.Closed {
		t.Error("the survey is still open")
	}
	if d := distribution(s); d.Token != nil || len(d.Recipients) != 2 {
		t.Errorf("distribution = %+v", d)
	}
	// Sorting out the answers is still possible.
	paul := s.participant("Paul Fantasie").ParticipantId
	s.assign(results(s.sven, s.Survey).Answers[0], &paul)
}

func TestInvalidLinksAllLookTheSame(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	visitor := e.client()
	second := addTenant(e, "Zweitverein", adminID(s.admin), api.Admin)
	s.admin.mustDo(http.StatusOK, "PUT", tenantPath(second, "modules/surveys"), api.UpdateModuleRequest{Enabled: true}, nil)

	expectInvalid := func(name string, tenant uuid.UUID, token string) {
		t.Helper()
		for path, body := range map[string]any{"": api.SurveyTokenRequest{Token: token}, "/response": answer(token, "Mia", "mia@example.org", s.Options[0].Id)} {
			var got api.Error
			if status := visitor.do("POST", publicPath(tenant, path), body, &got); status != http.StatusNotFound || got.Message != "Dieser Link ist nicht gültig." {
				t.Errorf("%s: %d %+v", name, status, got)
			}
		}
	}
	expectInvalid("wrong token", e.tenant, strings.Repeat("A", 43))
	expectInvalid("broken token", e.tenant, "%%%")
	expectInvalid("empty token", e.tenant, "")
	expectInvalid("long token", e.tenant, strings.Repeat("A", 500))
	expectInvalid("other tenant", second, s.token)
	expectInvalid("unknown tenant", uuid.New(), s.token)
	switchSurveys(s.admin, false)
	expectInvalid("module off", e.tenant, s.token)
	switchSurveys(s.admin, true)
	if _, err := e.owner.Exec(context.Background(), "UPDATE tenants SET active = false WHERE id = $1", e.tenant); err != nil {
		t.Fatal(err)
	}
	expectInvalid("suspended tenant", e.tenant, s.token)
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
				return visitor.do("POST", publicPath(e.tenant, "/response"), answer(s.token, "Mia", "mia@example.org", s.Options[0].Id), nil)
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
	s.answer("Mia Fantasie", "mia@example.org", s.Options[0].Id)
	assign := assignPath(s.Survey, results(s.sven, s.Survey).Answers[0])
	sara := signInWith(s.admin, "sara", "sports")
	zoe, zoeUser := signIn(s.admin, "zoe", api.Contributor)
	s.sven.mustDo(http.StatusOK, "PUT", surveyPath(s.Survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: s.Version, UserIds: []int64{zoeUser.Id}}, nil)
	daysLater(e, s.Survey, 3)

	restricted := []struct {
		method, path string
		body         any
	}{
		{"GET", surveyPath(s.Survey, "/distribution"), nil},
		{"POST", surveyPath(s.Survey, "/reminders"), api.RecordSurveyReminderRequest{Number: 1}},
		{"PUT", assign, api.AssignSurveyAnswerRequest{Version: 3}},
	}
	expectHidden := func(c *client) {
		t.Helper()
		c.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(s.Survey, "/results"), nil)
		for _, r := range restricted {
			c.expectError(http.StatusNotFound, "not_found", r.method, r.path, r.body)
		}
	}
	expectHidden(s.admin)
	expectHidden(sara)
	if a := results(zoe, s.Survey).Answers[0]; a.Name != "Mia Fantasie" || a.Email != nil {
		t.Errorf("a viewer sees %+v", a)
	}
	if a := results(s.sven, s.Survey).Answers[0]; a.Email == nil {
		t.Error("the responsible person does not see the e-mail address")
	}
	for _, r := range restricted {
		zoe.expectError(http.StatusForbidden, "forbidden", r.method, r.path, r.body)
	}

	first := e.tenant
	e.tenant = addTenant(e, "Zweitverein", s.Responsible.Id, api.Admin)
	switchSurveys(s.sven, true)
	expectHidden(s.sven)
	e.tenant = first
	switchSurveys(s.admin, false)
	expectHidden(s.sven)
}

func TestDraftsHaveNoLinkOrResults(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	draft := createSurvey(sven, surveyInput("Feier", "sports"))
	sven.expectError(http.StatusConflict, "conflict", "GET", surveyPath(draft, "/distribution"), nil)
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

func TestReminderIsDueUntilEveryoneIsMatched(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	daysLater(e, s.Survey, 3)
	s.answer("Mia Fantasie", "mia@example.org", s.Options[0].Id)
	s.answer("Fremde Person", "fremd@example.org", s.Options[0].Id)
	if listSurveys(s.sven)[0].DueReminder == nil {
		t.Error("an answer without a match ended the reminders")
	}
	s.answer("Paul Fantasie", "paul@example.org", s.Options[0].Id)
	if due := listSurveys(s.sven)[0].DueReminder; due != nil {
		t.Errorf("reminder %d is due", *due)
	}
}

func TestMissingPeopleOfMandatorySurveys(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.Mandatory = true })
	s.answer("Mia Fantasie", "mia@example.org", s.Options[0].Id)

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
