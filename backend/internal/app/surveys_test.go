package app_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func appFunctionPath(tenant uuid.UUID, rest string) string {
	return "/api/platform/tenants/" + tenant.String() + "/app-functions" + rest
}

func switchSurveys(operator *client, enabled bool) {
	operator.env.t.Helper()
	operator.mustDo(http.StatusOK, "PUT", appFunctionPath(operator.env.tenant, "/surveys"), api.UpdateAppFunctionRequest{Enabled: enabled}, nil)
}

func surveyInput(name string, department api.Department) api.SurveyInput {
	return api.SurveyInput{
		Name: name, Description: "Wir planen das Essen.", Department: department, Items: []api.SurveyItem{choice("Kommst du?", "Ja", "Nein")},
		TargetGroups: []api.TargetGroup{"active_adult", "passive"},
	}
}

func question(kind api.SurveyItemType, title string) api.SurveyItem {
	return api.SurveyItem{Id: uuid.New(), Type: kind, Title: title, Required: true}
}

func choice(title string, labels ...string) api.SurveyItem {
	return withOptions(question("choice", title), labels...)
}

func withOptions(item api.SurveyItem, labels ...string) api.SurveyItem {
	options := make([]api.SurveyOption, 0, len(labels))
	for _, l := range labels {
		options = append(options, api.SurveyOption{Id: uuid.New(), Label: l})
	}
	item.Options = &options
	return item
}

func ptr[T any](v T) *T { return &v }

func createSurvey(c *client, in api.SurveyInput) api.Survey {
	c.env.t.Helper()
	var s api.Survey
	c.mustDo(http.StatusCreated, "POST", "/t/surveys", in, &s)
	return s
}

func surveyPath(s api.Survey, rest string) string { return "/t/surveys/" + s.Id.String() + rest }

func updateOfSurvey(version int64, in api.SurveyInput) api.UpdateSurveyRequest {
	return api.UpdateSurveyRequest{
		Version: version, Name: in.Name, Description: in.Description, Department: in.Department, Items: in.Items,
		Mandatory: in.Mandatory, Anonymous: in.Anonymous, TargetGroups: in.TargetGroups,
	}
}

func startIn(t *testing.T, version int64, days int) api.StartSurveyRequest {
	t.Helper()
	berlin, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		t.Fatal(err)
	}
	y, m, d := time.Now().In(berlin).Date()
	return api.StartSurveyRequest{Version: version, Deadline: openapi_types.Date{Time: time.Date(y, m, d+days, 0, 0, 0, 0, time.UTC)}}
}

func listSurveys(c *client) []api.Survey {
	c.env.t.Helper()
	var list []api.Survey
	c.mustDo(http.StatusOK, "GET", "/t/surveys", nil, &list)
	return list
}

func TestAppFunctionsAreSwitchedByOperators(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	sven := signInWith(admin, "sven", "sports")
	berta, _ := signIn(admin, "berta", isAdmin)

	for _, c := range []*client{sven, berta} {
		c.expectError(http.StatusForbidden, "forbidden", "GET", appFunctionPath(e.tenant, ""), nil)
		c.expectError(http.StatusForbidden, "forbidden", "PUT", appFunctionPath(e.tenant, "/surveys"), api.UpdateAppFunctionRequest{Enabled: true})
	}
	sven.expectError(http.StatusNotFound, "not_found", "GET", "/t/surveys", nil)
	sven.expectError(http.StatusNotFound, "not_found", "POST", "/t/surveys", surveyInput("Feier", "sports"))

	switchSurveys(admin, true)
	switchSurveys(admin, true)
	if n := auditCount(e, "app_function.enabled"); n != 1 {
		t.Errorf("switching on was recorded %d times", n)
	}
	survey := createSurvey(sven, surveyInput("Feier", "sports"))
	var me api.Me
	sven.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	if !slices.Equal(me.Tenants[0].AppFunctions, []api.AppFunctionKey{"surveys"}) {
		t.Errorf("app functions = %v", me.Tenants[0].AppFunctions)
	}

	switchSurveys(admin, false)
	switchSurveys(admin, false)
	if n := auditCount(e, "app_function.disabled"); n != 1 {
		t.Errorf("switching off was recorded %d times", n)
	}
	if surveysEnabled(admin, e.tenant) {
		t.Error("surveys are still listed as switched on")
	}
	for method, path := range map[string]string{"GET": "", "PUT": "", "POST": "/start"} {
		body := map[string]any{"GET": nil, "PUT": updateOfSurvey(1, surveyInput("Neu", "sports")), "POST": startIn(t, 1, 14)}[method]
		sven.expectError(http.StatusNotFound, "not_found", method, surveyPath(survey, path), body)
	}
	sven.expectError(http.StatusNotFound, "not_found", "PUT", surveyPath(survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: 1, UserIds: []int64{}})

	switchSurveys(admin, true)
	if len(listSurveys(sven)) != 1 {
		t.Error("the survey was lost while the app function was off")
	}
}

func surveysEnabled(operator *client, tenant uuid.UUID) bool {
	operator.env.t.Helper()
	var appFunctions []api.AppFunction
	operator.mustDo(http.StatusOK, "GET", appFunctionPath(tenant, ""), nil, &appFunctions)
	i := slices.IndexFunc(appFunctions, func(m api.AppFunction) bool { return m.Key == "surveys" })
	if i < 0 {
		operator.env.t.Fatalf("surveys missing in %+v", appFunctions)
	}
	return appFunctions[i].Enabled
}

func TestOperatorsSwitchAppFunctionsOfForeignTenants(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	berta, user := signIn(operator, "berta", notAdmin)
	foreign := addTenant(e, "Zweitverein", user.Id, isAdmin)

	operator.mustDo(http.StatusOK, "PUT", appFunctionPath(foreign, "/surveys"), api.UpdateAppFunctionRequest{Enabled: true}, nil)
	if !surveysEnabled(operator, foreign) || surveysEnabled(operator, e.tenant) {
		t.Error("the app function was switched in the wrong tenant")
	}
	berta.mustDo(http.StatusOK, "GET", tenantPath(foreign, "surveys"), nil, nil)
	operator.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(foreign, "surveys"), nil)

	var page api.AuditPage
	operator.mustDo(http.StatusOK, "GET", "/api/platform/audit", nil, &page)
	if len(page.Entries) == 0 || page.Entries[0].Summary != `App-Funktion "Umfragen" für "Zweitverein" eingeschaltet` {
		t.Errorf("platform log = %+v", page.Entries)
	}
	berta.mustDo(http.StatusOK, "GET", tenantPath(foreign, "audit"), nil, &page)
	if len(page.Entries) != 0 {
		t.Errorf("tenant log = %+v", page.Entries)
	}

	unknown := uuid.New()
	operator.expectError(http.StatusNotFound, "not_found", "GET", appFunctionPath(unknown, ""), nil)
	operator.expectError(http.StatusNotFound, "not_found", "PUT", appFunctionPath(unknown, "/surveys"), api.UpdateAppFunctionRequest{Enabled: true})
	operator.expectError(http.StatusBadRequest, "invalid", "PUT", appFunctionPath(foreign, "/unknown"), api.UpdateAppFunctionRequest{Enabled: true})
}

func TestAppFunctionsBelongToOneTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	second := addTenant(e, "Zweitverein", adminID(admin), isAdmin)
	admin.expectError(http.StatusNotFound, "not_found", "GET", tenantPath(second, "surveys"), nil)
}

func TestSurveysNeedTheDepartment(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")

	admin.expectError(http.StatusForbidden, "forbidden", "POST", "/t/surveys", surveyInput("Feier", "sports"))
	sven.expectError(http.StatusForbidden, "forbidden", "POST", "/t/surveys", surveyInput("Feier", "events"))
	survey := createSurvey(sven, surveyInput("Feier", "sports"))
	sven.expectError(http.StatusForbidden, "forbidden", "PUT", surveyPath(survey, ""), updateOfSurvey(1, surveyInput("Feier", "events")))

	createMember(admin, "Mia", "passive")
	user := getUser(admin, survey.Responsible.Id)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", user.Id), withDepartments(user, []api.Department{}...), nil)
	sven.expectError(http.StatusForbidden, "forbidden", "POST", surveyPath(survey, "/start"), startIn(t, 1, 14))

	// The survey stays theirs, so they can still give access.
	var candidates []api.UserRef
	sven.mustDo(http.StatusOK, "GET", surveyPath(survey, "/viewer-candidates"), nil, &candidates)
	sven.mustDo(http.StatusOK, "PUT", surveyPath(survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: 1, UserIds: []int64{candidates[0].Id}}, nil)
}

func TestSurveysAreVisibleOnlyToChosenPeople(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	createMember(admin, "Mia", "passive")
	sven := signInWith(admin, "sven", "sports")
	sara := signInWith(admin, "sara", "sports")
	zoe, zoeUser := signIn(admin, "zoe", notAdmin)
	survey := createSurvey(sven, surveyInput("Feier", "sports"))

	for name, c := range map[string]*client{"admin": admin, "same department": sara, "contributor": zoe} {
		if n := len(listSurveys(c)); n != 0 {
			t.Errorf("%s sees %d surveys", name, n)
		}
		c.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(survey, ""), nil)
		c.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(survey, "/viewer-candidates"), nil)
		c.expectError(http.StatusNotFound, "not_found", "PUT", surveyPath(survey, ""), updateOfSurvey(1, surveyInput("Neu", "sports")))
		c.expectError(http.StatusNotFound, "not_found", "POST", surveyPath(survey, "/start"), startIn(t, 1, 14))
		c.expectError(http.StatusNotFound, "not_found", "PUT", surveyPath(survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: 1, UserIds: []int64{}})
	}

	sven.mustDo(http.StatusOK, "POST", surveyPath(survey, "/start"), startIn(t, 1, 14), &survey)
	viewers := api.UpdateSurveyViewersRequest{Version: survey.Version, UserIds: []int64{zoeUser.Id, zoeUser.Id, survey.Responsible.Id}}
	sven.mustDo(http.StatusOK, "PUT", surveyPath(survey, "/viewers"), viewers, &survey)
	if len(survey.Viewers) != 1 || survey.Viewers[0].DisplayName != zoeUser.DisplayName {
		t.Fatalf("viewers = %+v", survey.Viewers)
	}
	sven.mustDo(http.StatusOK, "PUT", surveyPath(survey, "/viewers"), viewers, nil)
	if n := auditCount(e, "survey.viewers_changed"); n != 1 {
		t.Errorf("access was recorded %d times", n)
	}
	if n := len(listSurveys(zoe)); n != 1 {
		t.Errorf("viewer sees %d surveys", n)
	}
	zoe.expectError(http.StatusForbidden, "forbidden", "GET", surveyPath(survey, "/viewer-candidates"), nil)
	zoe.expectError(http.StatusForbidden, "forbidden", "PUT", surveyPath(survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: survey.Version, UserIds: []int64{}})

	sven.expectError(http.StatusConflict, "outdated", "PUT", surveyPath(survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: 1, UserIds: []int64{}})
	sven.mustDo(http.StatusOK, "PUT", surveyPath(survey, "/viewers"), api.UpdateSurveyViewersRequest{Version: survey.Version, UserIds: []int64{}}, &survey)
	zoe.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(survey, ""), nil)
}

func TestSurveyAccessIsOnlyForTheTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	survey := createSurvey(sven, surveyInput("Feier", "sports"))
	first := e.tenant
	e.tenant = addTenant(e, "Zweitverein", adminID(admin), isAdmin)
	switchSurveys(admin, true)
	_, stranger := signIn(admin, "olaf", notAdmin)
	addMember(e, e.tenant, survey.Responsible.Id, isAdmin)

	sven.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(survey, ""), nil)
	sven.expectError(http.StatusNotFound, "not_found", "POST", surveyPath(survey, "/start"), startIn(t, 1, 14))
	if n := len(listSurveys(sven)); n != 0 {
		t.Errorf("%d surveys of another tenant are visible", n)
	}

	e.tenant = first
	sven.expectError(http.StatusBadRequest, "invalid", "PUT", surveyPath(survey, "/viewers"),
		api.UpdateSurveyViewersRequest{Version: 1, UserIds: []int64{stranger.Id}})
	var candidates []api.UserRef
	sven.mustDo(http.StatusOK, "GET", surveyPath(survey, "/viewer-candidates"), nil, &candidates)
	if len(candidates) != 1 || candidates[0].Id != adminID(admin) {
		t.Errorf("candidates = %+v", candidates)
	}
}

func TestSurveyInputIsValidated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	for name, change := range map[string]func(*api.SurveyInput){
		"blank name":        func(in *api.SurveyInput) { in.Name = " " },
		"blank description": func(in *api.SurveyInput) { in.Description = " " },
		"no items":          func(in *api.SurveyInput) { in.Items = nil },
		"only a section":    func(in *api.SurveyInput) { in.Items = []api.SurveyItem{question("section", "Teil")} },
		"unknown type":      func(in *api.SurveyInput) { in.Items[0].Type = "file" },
		"blank title":       func(in *api.SurveyInput) { in.Items[0].Title = " " },
		"same item twice":   func(in *api.SurveyInput) { in.Items = append(in.Items, in.Items[0]) },
		"one option":        func(in *api.SurveyInput) { in.Items[0] = choice("Kommst du?", "Ja") },
		"blank option":      func(in *api.SurveyInput) { in.Items[0] = choice("Kommst du?", "Ja", " ") },
		"same option twice": func(in *api.SurveyInput) { in.Items[0] = choice("Kommst du?", "Ja", "ja ") },
		"likert without statement": func(in *api.SurveyInput) {
			in.Items[0] = withOptions(question("likert", "Wie war es?"), "gut", "schlecht")
		},
		"rating without levels":   func(in *api.SurveyInput) { in.Items[0] = question("rating", "Wie war es?") },
		"jump to itself":          func(in *api.SurveyInput) { in.Items[0].GoTo = ptr(in.Items[0].Id.String()) },
		"option jumps to nowhere": func(in *api.SurveyInput) { (*in.Items[0].Options)[0].GoTo = ptr(uuid.NewString()) },
		"jump back": func(in *api.SurveyInput) {
			back := question("text", "Warum?")
			back.GoTo = ptr(in.Items[0].Id.String())
			in.Items = append(in.Items, back)
		},
		"no question is reached": func(in *api.SurveyInput) {
			section := question("section", "Teil")
			section.GoTo = ptr("end")
			in.Items = append([]api.SurveyItem{section, question("section", "Fragen")}, in.Items...)
		},
		"section jumps into itself": func(in *api.SurveyInput) {
			section, inside := question("section", "Teil"), question("text", "Warum?")
			section.GoTo = ptr(inside.Id.String())
			in.Items = append(in.Items, section, inside)
		},
		"mandatory and anonymous": func(in *api.SurveyInput) { in.Mandatory, in.Anonymous = true, true },
		"no target group":         func(in *api.SurveyInput) { in.TargetGroups = []api.TargetGroup{} },
	} {
		t.Run(name, func(t *testing.T) {
			in := surveyInput("Feier", "sports")
			change(&in)
			sven.expectError(http.StatusBadRequest, "invalid", "POST", "/t/surveys", in)
		})
	}
	createSurvey(sven, surveyInput("Feier", "sports"))
	sven.expectError(http.StatusConflict, "conflict", "POST", "/t/surveys", surveyInput("FEIER", "sports"))
}

func TestSurveyDraftIsEditedAndRecordedWithoutTexts(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	in := surveyInput("Geheimname", "sports")
	survey := createSurvey(sven, in)

	sven.mustDo(http.StatusOK, "PUT", surveyPath(survey, ""), updateOfSurvey(1, in), nil)
	if n := auditCount(e, "survey.updated"); n != 0 {
		t.Errorf("saving without a change was recorded %d times", n)
	}
	in.Items = []api.SurveyItem{question("section", "Teil eins"), choice("Vielleicht?", "Vielleicht", "Nein")}
	in.Items[1].Multiple = ptr(true)
	sven.mustDo(http.StatusOK, "PUT", surveyPath(survey, ""), updateOfSurvey(1, in), &survey)
	if len(survey.Items) != 2 || (*survey.Items[1].Options)[0].Label != "Vielleicht" || !*survey.Items[1].Multiple || survey.Version != 2 {
		t.Errorf("unexpected survey: %+v", survey)
	}
	in.Name = "Andere"
	sven.expectError(http.StatusConflict, "outdated", "PUT", surveyPath(survey, ""), updateOfSurvey(1, in))

	var stored string
	if err := e.owner.QueryRow(context.Background(),
		"SELECT string_agg(summary || details::text, ' ') FROM audit_log WHERE entity_type = 'survey'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	for _, text := range []string{"Geheimname", "Essen", "Vielleicht"} {
		if strings.Contains(stored, text) {
			t.Errorf("audit log contains %q: %s", text, stored)
		}
	}
	if !strings.Contains(stored, `["items"]`) {
		t.Errorf("changed fields are missing: %s", stored)
	}
}

func TestStartFixesParticipantsAndLocksTheSurvey(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	in := surveyInput("Feier", "sports")
	in.Mandatory = true
	survey := createSurvey(sven, in)

	createMember(admin, "Hanna", "hobby_player")
	ina := createMember(admin, "Ina", "passive")
	inactive := updateOf(ina)
	inactive.Active = false
	admin.mustDo(http.StatusOK, "PUT", "/t/members/"+ina.Id.String(), inactive, nil)
	sven.expectError(http.StatusBadRequest, "invalid", "POST", surveyPath(survey, "/start"), startIn(t, 1, 14))

	both := createMember(admin, "Mia", "active_adult", "passive")
	createMember(admin, "Paul", "passive")
	sven.expectError(http.StatusBadRequest, "invalid", "POST", surveyPath(survey, "/start"), startIn(t, 1, 7))
	sven.expectError(http.StatusConflict, "outdated", "POST", surveyPath(survey, "/start"), startIn(t, 9, 8))
	start := startIn(t, 1, 8)
	sven.mustDo(http.StatusOK, "POST", surveyPath(survey, "/start"), start, &survey)
	if survey.Participants != 2 || survey.Status != "running" || survey.StartedAt == nil || !survey.Deadline.Equal(start.Deadline.Time) {
		t.Errorf("unexpected survey: %+v", survey)
	}

	var details string
	if err := e.owner.QueryRow(context.Background(), "SELECT details::text FROM audit_log WHERE action = 'survey.started'").Scan(&details); err != nil || details != "{}" {
		t.Errorf("details of the start = %s, %v", details, err)
	}

	in.Name = "Anders"
	sven.expectError(http.StatusConflict, "conflict", "PUT", surveyPath(survey, ""), updateOfSurvey(survey.Version, in))
	sven.expectError(http.StatusConflict, "conflict", "POST", surveyPath(survey, "/start"), startIn(t, survey.Version, 20))

	changed := updateOf(both)
	changed.TargetGroups = []api.TargetGroup{"hobby_player"}
	admin.mustDo(http.StatusOK, "PUT", "/t/members/"+both.Id.String(), changed, nil)
	var groups []string
	var tokenLength int
	if err := e.owner.QueryRow(context.Background(),
		"SELECT p.target_groups, length(s.token) FROM surveys.participants p JOIN surveys.surveys s ON s.id = p.survey_id WHERE p.member_id = $1", both.Id).Scan(&groups, &tokenLength); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(groups, []string{"active_adult", "passive"}) || tokenLength != 32 {
		t.Errorf("groups %v, token of %d bytes", groups, tokenLength)
	}
}

func TestParallelStartsCreateOneSetOfParticipants(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "sports")
	createMember(admin, "Mia", "passive")
	survey := createSurvey(sven, surveyInput("Feier", "sports"))

	start := func() int { return sven.do("POST", surveyPath(survey, "/start"), startIn(t, 1, 14), nil) }
	got := inParallel(e, "SELECT 1 FROM surveys.surveys WHERE responsible_id = $1 FOR UPDATE", survey.Responsible.Id, start, start)
	if !slices.Equal(got, []int{http.StatusOK, http.StatusConflict}) {
		t.Errorf("statuses %v, want one 200 and one 409", got)
	}
	if n := auditCount(e, "survey.started"); n != 1 {
		t.Errorf("start was recorded %d times", n)
	}
	if n := listSurveys(sven)[0].Participants; n != 1 {
		t.Errorf("%d participants, want 1", n)
	}
}

func TestPreviousReleaseStillFindsItsModules(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	if old := me.Tenants[0].Modules; old == nil || !slices.Equal(*old, me.Tenants[0].AppFunctions) {
		t.Fatalf("tabs of the previous release get %v", old)
	}

	for _, sql := range []string{
		`INSERT INTO tenant_modules AS tm (tenant_id, module, enabled) VALUES ($1, 'tasks', true)
		 ON CONFLICT (tenant_id, module) DO UPDATE SET enabled = true WHERE NOT tm.enabled`,
		`UPDATE tenant_modules SET enabled = false WHERE tenant_id = $1 AND module = 'surveys' AND enabled`,
	} {
		if _, err := e.app.Exec(t.Context(), sql, e.tenant); err != nil {
			t.Fatalf("statement of the previous release: %v", err)
		}
	}
	got := e.strings(`SELECT tm.module FROM tenant_modules tm JOIN tenants t ON t.id = tm.tenant_id
		WHERE tm.tenant_id = $1 AND tm.enabled AND t.active FOR SHARE`, e.tenant)
	if !slices.Equal(got, []string{"tasks"}) {
		t.Fatalf("the previous release sees %v", got)
	}
	if now := e.strings(`SELECT app_function FROM tenant_app_functions WHERE tenant_id = $1 AND enabled`, e.tenant); !slices.Equal(now, []string{"tasks"}) {
		t.Fatalf("this release sees %v", now)
	}
}
