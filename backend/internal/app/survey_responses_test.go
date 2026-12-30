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

// option returns an option of the first question.
func (s runningSurvey) option(i int) api.SurveyValue {
	return api.SurveyValue{QuestionId: s.Items[0].Id, OptionIds: &[]uuid.UUID{(*s.Items[0].Options)[i].Id}}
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

func answer(token, name, email string, values ...api.SurveyValue) api.AnswerSurveyRequest {
	return api.AnswerSurveyRequest{Token: token, Name: &name, Email: &email, Values: append([]api.SurveyValue{}, values...)}
}

func (s runningSurvey) answer(name, email string, values ...api.SurveyValue) {
	s.sven.env.t.Helper()
	e := s.sven.env
	e.client().mustDo(http.StatusNoContent, "POST", publicPath(e.tenant, "/response"), answer(s.token, name, email, values...), nil)
}

func TestAnswersAreMatchedByNameAndEmail(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	yes, no := s.option(0), s.option(1)
	var seen api.PublicSurvey
	e.client().mustDo(http.StatusOK, "POST", publicPath(e.tenant, ""), api.SurveyTokenRequest{Token: s.token}, &seen)
	if seen.Name != "Feier" || len(seen.Items) != 1 || seen.Closed || seen.Anonymous {
		t.Fatalf("unexpected survey: %+v", seen)
	}

	s.answer(" mia  FANTASIE ", "Mia@Example.org", yes)
	s.answer("Paul Fantasie", "mia@example.org", no)
	s.answer("Fremde Person", "fremd@example.org", no)

	r := results(s.sven, s.Survey)
	if r.Counted != 3 || r.Questions[0].Counts[0].Count != 1 || r.Questions[0].Counts[1].Count != 2 || len(r.Answers) != 3 || r.Missing != nil {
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

	s.answer("Mia Fantasie", "familie@example.org", s.option(0))
	s.answer("Moritz Fantasie", "familie@example.org", s.option(0))
	r := results(sven, s.Survey)
	if r.Answers[0].Member != nil || r.Answers[1].Member == nil || r.Answers[1].Member.Name != "Moritz Fantasie" {
		t.Errorf("answers = %+v", r.Answers)
	}
}

func TestFirstAnswerCountsWithoutTellingAnyone(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	yes, no := s.option(0), s.option(1)
	for _, name := range []string{"Mia Fantasie", "Fremde Person"} {
		s.answer(name, "mia@example.org", yes)
		s.answer(name, "MIA@example.org", no)
	}
	r := results(s.sven, s.Survey)
	got := make([]bool, 0, 4)
	for _, a := range r.Answers {
		got = append(got, a.Counted)
	}
	if !slices.Equal(got, []bool{true, false, true, false}) || r.Counted != 2 || r.Questions[0].Counts[0].Count != 2 || r.Questions[0].Counts[1].Count != 0 {
		t.Errorf("results = %+v", r)
	}
}

func TestAnswersAreAssignedByHand(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	yes, no := s.option(0), s.option(1)
	paul := s.participant("Paul Fantasie").ParticipantId
	s.answer("Paule Fantasie", "paul@example.org", yes)
	s.answer("Paul Fantasie", "paul@example.org", no)
	typo := results(s.sven, s.Survey).Answers[0]

	s.assign(typo, &paul)
	r := results(s.sven, s.Survey)
	if r.Counted != 1 || r.Questions[0].Counts[0].Count != 1 || !r.Answers[0].Counted || r.Answers[1].Counted {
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
	s.answer("Mia Fantasie", "neu@example.org", s.option(0))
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
	s.answer("Mia Fantasie", "neu@example.org", s.option(1))
	setEmail("nochmal@example.org")
	s.answer("Mia Fantasie", "neu@example.org", s.option(1))
	r := results(s.sven, s.Survey)
	for _, a := range r.Answers {
		if a.Member == nil || a.Member.Name != "Mia Fantasie" {
			t.Errorf("answer = %+v", a)
		}
	}
	if r.Counted != 1 || r.Questions[0].Counts[0].Count != 1 {
		t.Errorf("results = %+v", r)
	}
}

func TestAnonymousSurveysShowOnlyCounts(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.Anonymous = true })
	visitor, respond := e.client(), publicPath(e.tenant, "/response")
	visitor.expectError(http.StatusBadRequest, "invalid", "POST", respond, answer(s.token, "Mia Fantasie", "mia@example.org", s.option(0)))
	for range 2 {
		visitor.mustDo(http.StatusNoContent, "POST", respond, api.AnswerSurveyRequest{Token: s.token, Values: []api.SurveyValue{s.option(0)}}, nil)
	}
	daysLater(e, s.Survey, 13)
	if r := results(s.sven, s.Survey); r.Counted != 2 || r.Questions[0].Counts[0].Count != 2 || len(r.Answers) != 0 || r.Missing != nil {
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
	yes, no := s.option(0), s.option(1)
	for name, in := range map[string]api.AnswerSurveyRequest{
		"no name":                  {Token: s.token, Email: answer("", "", "mia@example.org").Email, Values: []api.SurveyValue{yes}},
		"no e-mail address":        {Token: s.token, Name: answer("", "Mia", "").Name, Values: []api.SurveyValue{yes}},
		"blank name":               answer(s.token, " ", "mia@example.org", yes),
		"broken e-mail address":    answer(s.token, "Mia", "mia", yes),
		"two options":              answer(s.token, "Mia", "mia@example.org", yes, no),
		"question of other survey": answer(s.token, "Mia", "mia@example.org", yes, runningSurvey{Survey: other}.option(0)),
		"option of other survey":   answer(s.token, "Mia", "mia@example.org", api.SurveyValue{QuestionId: yes.QuestionId, OptionIds: runningSurvey{Survey: other}.option(0).OptionIds}),
		"nothing":                  answer(s.token, "Mia", "mia@example.org"),
	} {
		t.Run(name, func(t *testing.T) {
			e.client().expectError(http.StatusBadRequest, "invalid", "POST", publicPath(e.tenant, "/response"), in)
		})
	}
	if n := auditCount(e, "survey.answered"); n != 0 {
		t.Errorf("%d rejected answers were recorded", n)
	}
}

func TestAllQuestionTypesAreAnsweredAndSummedUp(t *testing.T) {
	e := newEnv(t)
	food := choice("Essen?", "Fleisch", "Vegetarisch")
	food.Multiple, food.AllowOther = ptr(true), ptr(true)
	comment, guests := question("text", "Noch etwas?"), question("text", "Wie viele Gäste?")
	guests.Format = ptr(api.SurveyTextFormat("number"))
	day, stars, nps := question("date", "Wann?"), question("rating", "Wie war es?"), question("nps", "Weiterempfehlen?")
	stars.Levels = ptr(5)
	order, likert := withOptions(question("ranking", "Lieblingsort?"), "See", "Halle"), withOptions(question("likert", "Stimmst du zu?"), "ja", "nein")
	likert.Statements = &[]api.SurveyStatement{{Id: uuid.New(), Label: "Es war schön."}}
	s := startSurvey(t, e, func(in *api.SurveyInput) {
		in.Items = []api.SurveyItem{food, comment, guests, day, stars, nps, order, likert}
	})
	see, hall := (*order.Options)[0].Id, (*order.Options)[1].Id
	filled := func(text string, n float64, ranks ...uuid.UUID) []api.SurveyValue {
		return []api.SurveyValue{
			{QuestionId: food.Id, OptionIds: &[]uuid.UUID{(*food.Options)[1].Id}, Other: ptr(" Fisch ")},
			{QuestionId: comment.Id, Text: &text},
			{QuestionId: guests.Id, Number: &n},
			{QuestionId: day.Id, Date: ptr("2027-05-01")},
			{QuestionId: stars.Id, Number: &n},
			{QuestionId: nps.Id, Number: ptr(n + 5)},
			{QuestionId: order.Id, OptionIds: &ranks},
			{QuestionId: likert.Id, Statements: &[]api.SurveyStatementValue{{StatementId: (*likert.Statements)[0].Id, OptionId: (*likert.Options)[0].Id}}},
		}
	}
	s.answer("Mia Fantasie", "mia@example.org", filled("Zelt", 4, hall, see)...)
	s.answer("Paul Fantasie", "paul@example.org", filled("Anhänger", 1, hall, see)...)

	got := results(s.sven, s.Survey)
	q := got.Questions
	if c := q[0].Counts; c[0].Count != 0 || c[1].Count != 2 || c[2].Key != "other" || c[2].Count != 2 || q[0].Texts[0] != "Fisch" {
		t.Errorf("choice = %+v", q[0])
	}
	if !slices.Equal(q[1].Texts, []string{"Anhänger", "Zelt"}) {
		t.Errorf("text = %+v", q[1])
	}
	if *q[2].Sum != 5 || *q[2].Average != 2.5 || len(q[2].Counts) != 2 {
		t.Errorf("number = %+v", q[2])
	}
	if len(q[3].Counts) != 1 || q[3].Counts[0].Key != "2027-05-01" || q[3].Counts[0].Count != 2 {
		t.Errorf("date = %+v", q[3])
	}
	if len(q[4].Counts) != 5 || q[4].Counts[3].Count != 1 || *q[4].Average != 2.5 {
		t.Errorf("rating = %+v", q[4])
	}
	if len(q[5].Counts) != 11 || *q[5].Score != 0 {
		t.Errorf("nps = %+v", q[5])
	}
	if c := q[6].Counts; c[0].Label != "Halle" || *c[0].AverageRank != 1 || *c[1].AverageRank != 2 {
		t.Errorf("ranking = %+v", q[6])
	}
	if q[7].Statements[0].Counts[0].Count != 2 {
		t.Errorf("likert = %+v", q[7])
	}
	if v := got.Answers[0].Values; len(v) != 8 || *v[1].Text != "Zelt" || !slices.Equal(*v[6].OptionIds, []uuid.UUID{hall, see}) {
		t.Errorf("answer = %+v", v)
	}
}

func TestOnlyQuestionsOnTheWayAreAnswered(t *testing.T) {
	e := newEnv(t)
	food := choice("Essen?", "Fleisch", "Vegetarisch")
	s := startSurvey(t, e, func(in *api.SurveyInput) {
		(*in.Items[0].Options)[1].GoTo = ptr("end")
		in.Items = append(in.Items, food)
	})
	meat := api.SurveyValue{QuestionId: food.Id, OptionIds: &[]uuid.UUID{(*food.Options)[0].Id}}
	path := publicPath(e.tenant, "/response")
	e.client().expectError(http.StatusBadRequest, "invalid", "POST", path, answer(s.token, "Mia Fantasie", "mia@example.org", s.option(0)))
	e.client().expectError(http.StatusBadRequest, "invalid", "POST", path, answer(s.token, "Mia Fantasie", "mia@example.org", s.option(1), meat))
	s.answer("Mia Fantasie", "mia@example.org", s.option(1))
	s.answer("Paul Fantasie", "paul@example.org", s.option(0), meat)
	if q := results(s.sven, s.Survey).Questions; q[0].Answered != 2 || q[1].Answered != 1 {
		t.Errorf("results = %+v", q)
	}
}

func TestAuditLogDoesNotTellWhoAnswered(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	s.answer("Mia Fantasie", "mia@example.org", s.option(0))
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
	s.answer("Mia Fantasie", "mia@example.org", s.option(0))
	daysLater(e, s.Survey, 1)
	visitor.expectError(http.StatusConflict, "conflict", "POST", publicPath(e.tenant, "/response"), answer(s.token, "Paul Fantasie", "paul@example.org", s.option(0)))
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
	second := addTenant(e, "Zweitverein", adminID(s.admin), isAdmin)
	s.admin.mustDo(http.StatusOK, "PUT", appFunctionPath(second, "/surveys"), api.UpdateAppFunctionRequest{Enabled: true}, nil)

	expectInvalid := func(name string, tenant uuid.UUID, token string) {
		t.Helper()
		for path, body := range map[string]any{"": api.SurveyTokenRequest{Token: token}, "/response": answer(token, "Mia", "mia@example.org", s.option(0))} {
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
	expectInvalid("app function off", e.tenant, s.token)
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
		"app function off": "UPDATE tenant_app_functions SET enabled = false WHERE tenant_id = (SELECT tenant_id FROM memberships WHERE user_id = $1)",
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := e.owner.Exec(context.Background(), "WITH t AS (UPDATE tenants SET active = true) UPDATE tenant_app_functions SET enabled = true"); err != nil {
				t.Fatal(err)
			}
			got := inParallel(e, sql, s.Responsible.Id, func() int {
				return visitor.do("POST", publicPath(e.tenant, "/response"), answer(s.token, "Mia", "mia@example.org", s.option(0)), nil)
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
	s.answer("Mia Fantasie", "mia@example.org", s.option(0))
	assign := assignPath(s.Survey, results(s.sven, s.Survey).Answers[0])
	sara := signInWith(s.admin, "sara", "sports")
	zoe, zoeUser := signIn(s.admin, "zoe", notAdmin)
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
	e.tenant = addTenant(e, "Zweitverein", s.Responsible.Id, isAdmin)
	switchSurveys(s.admin, true)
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
	s.answer("Mia Fantasie", "mia@example.org", s.option(0))
	s.answer("Fremde Person", "fremd@example.org", s.option(0))
	if listSurveys(s.sven)[0].DueReminder == nil {
		t.Error("an answer without a match ended the reminders")
	}
	s.answer("Paul Fantasie", "paul@example.org", s.option(0))
	if due := listSurveys(s.sven)[0].DueReminder; due != nil {
		t.Errorf("reminder %d is due", *due)
	}
}

func TestMissingPeopleOfMandatorySurveys(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, func(in *api.SurveyInput) { in.Mandatory = true })
	s.answer("Mia Fantasie", "mia@example.org", s.option(0))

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
