package app_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes/sample"
)

func switchProcesses(operator *client, enabled bool) {
	operator.env.t.Helper()
	operator.mustDo(http.StatusOK, "PUT", appFunctionPath(operator.env.tenant, "/processes"), api.UpdateAppFunctionRequest{Enabled: enabled}, nil)
}

func startRequest(title string) api.StartProcessRunRequest {
	return api.StartProcessRunRequest{Process: "sample", Title: title, EventDate: *day("2027-06-12")}
}

func startRun(c *client) api.ProcessRunDetail {
	c.env.t.Helper()
	var d api.ProcessRunDetail
	c.mustDo(http.StatusCreated, "POST", "/t/process-runs", startRequest("Sommerausflug"), &d)
	return d
}

func runPath(d api.ProcessRunDetail, rest string) string {
	return "/t/process-runs/" + d.Run.Id.String() + rest
}

func getRun(c *client, d api.ProcessRunDetail) api.ProcessRunDetail {
	c.env.t.Helper()
	var out api.ProcessRunDetail
	c.mustDo(http.StatusOK, "GET", runPath(d, ""), nil, &out)
	return out
}

func listRuns(c *client, query string) []api.ProcessRun {
	c.env.t.Helper()
	var list []api.ProcessRun
	c.mustDo(http.StatusOK, "GET", "/t/process-runs"+query, nil, &list)
	return list
}

var stepTitles = map[string]string{
	"plan": "Ziel und Programm festlegen", "costs": "Kosten schätzen", "approval": "Kosten freigeben",
	"bus": "Bus buchen", "invitation": "Jugend einladen", "accounting": "Ausflug abrechnen",
}

func step(d api.ProcessRunDetail, key string) api.ProcessStep {
	i := slices.IndexFunc(d.Steps, func(s api.ProcessStep) bool { return s.Title == stepTitles[key] })
	return d.Steps[i]
}

func actionPath(d api.ProcessRunDetail, key string) string {
	return runPath(d, "/steps/"+step(d, key).Id.String()+"/actions")
}

func action(d api.ProcessRunDetail, name string) api.ProcessStepActionRequest {
	return api.ProcessStepActionRequest{Version: d.Run.Version, Action: api.ProcessStepActionRequestAction(name)}
}

// act works on the current version of the run and returns the next one.
func act(c *client, d api.ProcessRunDetail, key, name string) api.ProcessRunDetail {
	c.env.t.Helper()
	d = getRun(c, d)
	var out api.ProcessRunDetail
	c.mustDo(http.StatusOK, "POST", actionPath(d, key), action(d, name), &out)
	return out
}

func refuseAct(c *client, d api.ProcessRunDetail, key, name string, status int, code string) {
	c.env.t.Helper()
	c.expectError(status, code, "POST", actionPath(d, key), action(getRun(c, d), name))
}

func closeRun(d api.ProcessRunDetail, state string) api.CloseProcessRunRequest {
	return api.CloseProcessRunRequest{Version: d.Run.Version, State: api.CloseProcessRunRequestState(state)}
}

func updateOfRun(d api.ProcessRunDetail, title, date string) api.UpdateProcessRunRequest {
	return api.UpdateProcessRunRequest{Version: d.Run.Version, Title: title, EventDate: *day(date)}
}

type processEnv struct {
	*env
	admin                   *client
	eva, emil, ben, jo, max *client
	emilID, benID, evaID    int64
	joUser                  api.User
}

func processOptions(definitions ...processes.Definition) app.Options {
	return app.Options{SessionTTL: time.Hour, Processes: definitions}
}

// newProcessEnv has eva and emil for events, ben for the board, jo for youth and max for sports.
// The admin has no department, and nobody is there for finance.
func newProcessEnv(t *testing.T) processEnv {
	t.Helper()
	e := newEnvWith(t, processOptions(sample.Definition))
	admin := setupAdmin(t, e)
	switchProcesses(admin, true)
	pe := processEnv{env: e, admin: admin}
	add := func(name string, departments ...api.Department) (*client, api.User) {
		c, user := signIn(admin, name, notAdmin)
		giveDepartments(admin, user.Id, departments...)
		return c, getUser(admin, user.Id)
	}
	var u api.User
	pe.eva, u = add("eva", "events")
	pe.evaID = u.Id
	pe.emil, u = add("emil", "events")
	pe.emilID = u.Id
	pe.ben, u = add("ben", "board")
	pe.benID = u.Id
	pe.jo, pe.joUser = add("jo", "youth")
	pe.max, _ = add("max", "sports")
	return pe
}

// giveDepartments replaces the departments of an account, except the one for admins.
func giveDepartments(admin *client, userID int64, departments ...api.Department) {
	admin.env.t.Helper()
	user := getUser(admin, userID)
	if administration := administrationOf(admin); slices.Contains(user.Departments, administration) {
		departments = append(departments, administration)
	}
	onlyDepartments(admin, userID, departments...)
}

func onlyDepartments(admin *client, userID int64, departments ...api.Department) {
	admin.env.t.Helper()
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", userID), withDepartments(getUser(admin, userID), append([]api.Department{}, departments...)...), nil)
}

func TestProcessesNeedTheAppFunction(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	switchProcesses(e.admin, false)
	for _, r := range append(runEdits(run),
		taskRequest{"GET", "/t/processes", nil}, taskRequest{"GET", "/t/process-runs", nil},
		taskRequest{"POST", "/t/process-runs", startRequest("  ")}, taskRequest{"GET", runPath(run, ""), nil},
	) {
		e.eva.expectError(http.StatusNotFound, "not_found", r.method, r.path, r.body)
	}
	switchProcesses(e.admin, true)
	if n := len(listRuns(e.eva, "")); n != 1 {
		t.Errorf("%d runs after switching on again, want 1", n)
	}
}

func TestProcessAppFunctionIsHiddenWithoutProcesses(t *testing.T) {
	admin := setupAdmin(t, newEnv(t))
	var list []api.AppFunction
	admin.mustDo(http.StatusOK, "GET", appFunctionPath(admin.env.tenant, ""), nil, &list)
	for _, m := range list {
		if m.Key == "processes" {
			t.Error("app function is offered although the server knows no process")
		}
	}
}

// runEdits are valid requests to every endpoint that changes a run.
func runEdits(d api.ProcessRunDetail) []taskRequest {
	return []taskRequest{
		{"PUT", runPath(d, ""), updateOfRun(d, "Neu", "2027-06-13")},
		{"PUT", runPath(d, "/state"), closeRun(d, "cancelled")},
		{"PUT", runPath(d, "/responsible"), api.TakeOverProcessRunRequest{Version: d.Run.Version}},
		{"POST", actionPath(d, "plan"), action(d, "complete")},
	}
}

func TestStartingNeedsTheDepartment(t *testing.T) {
	e := newProcessEnv(t)
	for name, tc := range map[string]struct {
		c       *client
		allowed bool
	}{"events": {e.eva, true}, "board": {e.ben, true}, "admin": {e.admin, false}, "youth": {e.jo, false}, "sports": {e.max, false}} {
		var list []api.Process
		tc.c.mustDo(http.StatusOK, "GET", "/t/processes", nil, &list)
		if (len(list) == 1) != tc.allowed {
			t.Errorf("%s may start %d processes", name, len(list))
		}
		if tc.allowed {
			startRun(tc.c)
		} else {
			tc.c.expectError(http.StatusForbidden, "forbidden", "POST", "/t/process-runs", startRequest("Ausflug"))
		}
	}
	e.eva.expectError(http.StatusBadRequest, "invalid", "POST", "/t/process-runs", startRequest("   "))
	unknown := startRequest("Ausflug")
	unknown.Process = "unknown"
	e.eva.expectError(http.StatusNotFound, "not_found", "POST", "/t/process-runs", unknown)
}

func TestStartCopiesTheSteps(t *testing.T) {
	e := newProcessEnv(t)
	started := startRun(e.eva)
	d := getRun(e.eva, started)
	want := []string{"plan 2027-05-01", "costs 2027-05-08", "approval 2027-05-13", "bus 2027-05-15", "invitation 2027-05-22", "accounting 2027-06-19"}
	if len(d.Steps) != len(want) {
		t.Fatalf("%d steps, want %d", len(d.Steps), len(want))
	}
	for i, w := range want {
		key, due, _ := strings.Cut(w, " ")
		if s := d.Steps[i]; s.Title != stepTitles[key] || s.DueDate.String() != due || s.State != "open" {
			t.Errorf("step %d is %+v, want %s", i, s, w)
		}
	}
	if d.Run.Responsible.Id != e.evaID || !d.CanManage || d.Run.State != "running" || d.Run.StepsTotal != 6 || d.Run.StepsClosed != 0 {
		t.Errorf("unexpected run: %+v", d.Run)
	}
	if next := d.Run.NextStep; next == nil || next.Title != stepTitles["plan"] {
		t.Errorf("next step: %+v", next)
	}
	if bus := step(d, "bus"); bus.Department != nil || !bus.CanAct || bus.Condition == nil || !slices.Equal(bus.WaitingFor, []string{stepTitles["approval"]}) {
		t.Errorf("unexpected bus step: %+v", bus)
	}
}

func TestUnstaffedDepartmentsAreReported(t *testing.T) {
	e := newProcessEnv(t)
	unstaffed := func() []api.Department {
		var list []api.Process
		e.eva.mustDo(http.StatusOK, "GET", "/t/processes", nil, &list)
		return list[0].UnstaffedDepartments
	}
	if got := unstaffed(); !slices.Equal(got, []api.Department{"finance"}) {
		t.Errorf("unstaffed: %v", got)
	}
	setActive(e.admin, e.joUser, false)
	if got := unstaffed(); !slices.Equal(got, []api.Department{"finance", "youth"}) {
		t.Errorf("unstaffed after deactivating: %v", got)
	}
}

func TestRunsAreVisibleToInvolvedDepartments(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	for _, c := range []*client{e.eva, e.emil, e.ben, e.jo} {
		getRun(c, run)
		if n := len(listRuns(c, "")); n != 1 {
			t.Errorf("%d runs, want 1", n)
		}
	}
	if getRun(e.emil, run).CanManage {
		t.Error("only the responsible person may manage the run")
	}
	for _, c := range []*client{e.admin, e.max} {
		if n := len(listRuns(c, "?includeClosed=true")); n != 0 {
			t.Errorf("%d runs, want none", n)
		}
		for _, r := range append(runEdits(run), taskRequest{"GET", runPath(run, ""), nil}) {
			c.expectError(http.StatusNotFound, "not_found", r.method, r.path, r.body)
		}
	}
}

func TestRunsBelongToOneTenant(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	first := e.tenant
	second := addTenant(e.env, "Zweitverein", e.evaID, notAdmin)
	if _, err := e.owner.Exec(context.Background(), "INSERT INTO membership_departments (tenant_id, user_id, department_key) SELECT tenant_id, user_id, 'events' FROM memberships WHERE tenant_id = $1", second); err != nil {
		t.Fatal(err)
	}
	if _, err := e.owner.Exec(context.Background(), "INSERT INTO tenant_app_functions (tenant_id, app_function, enabled) VALUES ($1, 'processes', true)", second); err != nil {
		t.Fatal(err)
	}
	e.tenant = second
	for _, r := range append(runEdits(run), taskRequest{"GET", runPath(run, ""), nil}) {
		e.eva.expectError(http.StatusNotFound, "not_found", r.method, r.path, r.body)
		e.emil.expectError(http.StatusForbidden, "forbidden", r.method, r.path, r.body)
	}
	e.tenant = first
	if got := getRun(e.eva, run); got.Run.Version != run.Run.Version {
		t.Errorf("the run changed: %+v", got.Run)
	}
}

func TestRunOutlivesItsDefinition(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	other := sample.Definition
	other.Key, other.Name = "other", "Anderer Prozess"
	srv := httptest.NewServer(newHandler(t, e.app, processOptions(other)))
	t.Cleanup(srv.Close)
	e.url = srv.URL
	d := act(e.eva, run, "plan", "complete")
	if d.Run.ProcessName != sample.Definition.Name || len(d.Steps) != 6 || d.Run.StepsClosed != 1 {
		t.Errorf("unexpected run: %+v", d.Run)
	}
}

func TestStepsBelongToTheirDepartment(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	for _, name := range []string{"claim", "release", "complete", "skip", "reopen"} {
		refuseAct(e.jo, run, "plan", name, http.StatusForbidden, "forbidden")
		refuseAct(e.emil, run, "bus", name, http.StatusForbidden, "forbidden")
	}
	if step(getRun(e.jo, run), "plan").CanAct {
		t.Error("jo sees actions for a foreign step")
	}
	act(e.emil, run, "plan", "complete")
	missing := runPath(run, "/steps/"+uuid.NewString()+"/actions")
	e.eva.expectError(http.StatusNotFound, "not_found", "POST", missing, action(getRun(e.eva, run), "claim"))
}

func TestStepsFollowTheirOrder(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	refuseAct(e.eva, run, "costs", "complete", http.StatusConflict, "conflict")
	act(e.eva, run, "costs", "claim")
	act(e.eva, run, "plan", "complete")
	refuseAct(e.eva, run, "plan", "complete", http.StatusConflict, "conflict")
	refuseAct(e.eva, run, "plan", "claim", http.StatusConflict, "conflict")
	d := act(e.emil, run, "costs", "complete")
	if s := step(d, "costs"); s.State != "done" || s.ClosedBy.Id != e.emilID || s.ClosedAt == nil {
		t.Errorf("unexpected step: %+v", s)
	}
	if next := d.Run.NextStep; next == nil || next.Title != stepTitles["approval"] || *next.Department != "board" {
		t.Errorf("next step: %+v", next)
	}
}

func TestApprovalNeedsAnotherPerson(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	giveDepartments(e.admin, e.benID, "board", "events")
	act(e.ben, run, "plan", "complete")
	act(e.ben, run, "costs", "complete")
	refuseAct(e.ben, run, "approval", "complete", http.StatusForbidden, "forbidden")
	if !step(getRun(e.ben, run), "approval").ChecksOwnWork {
		t.Error("ben is not told that somebody else has to approve")
	}
	giveDepartments(e.admin, e.evaID, "board", "events")
	act(e.eva, run, "approval", "complete")
}

func TestOnlyConditionalStepsAreSkipped(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	refuseAct(e.eva, run, "plan", "skip", http.StatusConflict, "conflict")
	refuseAct(e.eva, run, "bus", "skip", http.StatusConflict, "conflict")
	act(e.eva, run, "plan", "complete")
	act(e.eva, run, "costs", "complete")
	act(e.ben, run, "approval", "complete")
	if d := act(e.eva, run, "bus", "skip"); step(d, "bus").State != "skipped" || d.Run.StepsClosed != 4 {
		t.Errorf("unexpected run: %+v", d.Run)
	}
}

func TestClaimsAreVisibleAndCanChangeHands(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	first := act(e.eva, run, "plan", "claim")
	if again := act(e.eva, run, "plan", "claim"); again.Run.Version != first.Run.Version {
		t.Error("claiming twice counts as a change")
	}
	if d := act(e.emil, run, "plan", "claim"); step(d, "plan").ClaimedBy.Id != e.emilID {
		t.Errorf("unexpected step: %+v", step(d, "plan"))
	}
	refuseAct(e.eva, run, "plan", "release", http.StatusConflict, "conflict")
	act(e.eva, run, "plan", "complete")
	act(e.emil, run, "costs", "claim")
	if d := act(e.emil, run, "costs", "release"); step(d, "costs").ClaimedBy != nil {
		t.Error("the step is still claimed")
	}
}

func TestReopening(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	refuseAct(e.eva, run, "plan", "reopen", http.StatusConflict, "conflict")
	act(e.eva, run, "plan", "complete")
	d := act(e.eva, run, "costs", "complete")
	if step(d, "plan").CanReopen || !step(d, "costs").CanReopen {
		t.Error("only the last of dependent steps can be reopened")
	}
	refuseAct(e.eva, run, "plan", "reopen", http.StatusConflict, "conflict")
	act(e.emil, run, "costs", "reopen")
	d = act(e.eva, run, "plan", "reopen")
	if s := step(d, "plan"); s.State != "open" || s.ClosedBy != nil || s.ClosedAt != nil {
		t.Errorf("unexpected step: %+v", s)
	}
}

func TestMovingTheEventDate(t *testing.T) {
	e := newProcessEnv(t)
	d := act(e.eva, startRun(e.eva), "plan", "complete")
	e.emil.expectError(http.StatusForbidden, "forbidden", "PUT", runPath(d, ""), updateOfRun(d, "Neu", "2027-06-19"))
	e.eva.expectError(http.StatusBadRequest, "invalid", "PUT", runPath(d, ""), updateOfRun(d, "  ", "2027-06-19"))
	var moved api.ProcessRunDetail
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, ""), updateOfRun(d, "Herbstausflug", "2027-06-19"), &moved)
	for key, want := range map[string]string{"plan": "2027-05-01", "costs": "2027-05-15", "accounting": "2027-06-26"} {
		if got := step(moved, key).DueDate.String(); got != want {
			t.Errorf("%s is due %s, want %s", key, got, want)
		}
	}
	if moved.Run.Title != "Herbstausflug" || moved.Run.EventDate.String() != "2027-06-19" {
		t.Errorf("unexpected run: %+v", moved.Run)
	}
	e.eva.expectError(http.StatusConflict, "outdated", "PUT", runPath(d, ""), updateOfRun(d, "Alt", "2027-06-12"))
	var same api.ProcessRunDetail
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, ""), updateOfRun(moved, " Herbstausflug ", "2027-06-19"), &same)
	if same.Run.Version != moved.Run.Version {
		t.Error("unchanged input raised the version")
	}
}

func moveRun(c *client, d api.ProcessRunDetail, date string) api.ProcessRunDetail {
	c.env.t.Helper()
	var out api.ProcessRunDetail
	c.mustDo(http.StatusOK, "PUT", runPath(d, ""), updateOfRun(d, d.Run.Title, date), &out)
	return out
}

func TestReopenedStepsFollowTheEventDate(t *testing.T) {
	e := newProcessEnv(t)
	d := moveRun(e.eva, act(e.eva, startRun(e.eva), "plan", "complete"), "2027-06-19")
	d = act(e.eva, d, "plan", "reopen")
	if got := step(d, "plan").DueDate.String(); got != "2027-05-08" {
		t.Errorf("plan is due %s, want 2027-05-08", got)
	}
}

func TestCorrectingAMistypedYear(t *testing.T) {
	e := newProcessEnv(t)
	d := moveRun(e.eva, startRun(e.eva), "0027-06-19")
	d = moveRun(e.eva, d, "2027-06-19")
	for key, want := range map[string]string{"plan": "2027-05-08", "accounting": "2027-06-26"} {
		if got := step(d, key).DueDate.String(); got != want {
			t.Errorf("%s is due %s, want %s", key, got, want)
		}
	}
}

func TestRepeatingAChangeIsNoConflict(t *testing.T) {
	e := newProcessEnv(t)
	d := startRun(e.eva)
	moved := moveRun(e.eva, d, "2027-06-19")
	if again := moveRun(e.eva, d, "2027-06-19"); again.Run.Version != moved.Run.Version {
		t.Error("repeating an edit raised the version")
	}
	var claimed, again api.ProcessRunDetail
	e.eva.mustDo(http.StatusOK, "POST", actionPath(moved, "plan"), action(moved, "claim"), &claimed)
	e.eva.mustDo(http.StatusOK, "POST", actionPath(moved, "plan"), action(moved, "claim"), &again)
	if again.Run.Version != claimed.Run.Version {
		t.Error("repeating a claim raised the version")
	}
}

func TestClosingARun(t *testing.T) {
	e := newProcessEnv(t)
	d := act(e.eva, startRun(e.eva), "plan", "complete")
	e.eva.expectError(http.StatusConflict, "conflict", "PUT", runPath(d, "/state"), closeRun(d, "completed"))
	e.emil.expectError(http.StatusForbidden, "forbidden", "PUT", runPath(d, "/state"), closeRun(d, "cancelled"))
	var cancelled api.ProcessRunDetail
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, "/state"), closeRun(d, "cancelled"), &cancelled)
	if step(cancelled, "plan").State != "done" || step(cancelled, "costs").State != "skipped" || cancelled.Run.State != "cancelled" || cancelled.CanManage {
		t.Errorf("unexpected run: %+v", cancelled)
	}
	for _, r := range append(runEdits(cancelled), taskRequest{"POST", actionPath(cancelled, "plan"), action(cancelled, "reopen")}) {
		e.eva.expectError(http.StatusConflict, "conflict", r.method, r.path, r.body)
	}
	if n, all := len(listRuns(e.eva, "")), len(listRuns(e.eva, "?includeClosed=true")); n != 0 || all != 1 {
		t.Errorf("%d running and %d runs in total, want 0 and 1", n, all)
	}

	giveDepartments(e.admin, e.emilID, "finance", "events")
	d = startRun(e.eva)
	for _, s := range []struct {
		c         *client
		key, name string
	}{{e.eva, "plan", "complete"}, {e.eva, "costs", "complete"}, {e.ben, "approval", "complete"}, {e.eva, "bus", "skip"}, {e.jo, "invitation", "complete"}, {e.emil, "accounting", "complete"}} {
		d = act(s.c, d, s.key, s.name)
	}
	var completed api.ProcessRunDetail
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, "/state"), closeRun(d, "completed"), &completed)
	if completed.Run.State != "completed" || completed.Run.NextStep != nil || completed.Run.StepsClosed != 6 {
		t.Errorf("unexpected run: %+v", completed.Run)
	}
}

func TestParallelCompletionIsRecordedOnce(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	codes := make([]int, 2)
	var wg sync.WaitGroup
	for i, c := range []*client{e.eva, e.emil} {
		wg.Go(func() { codes[i] = c.do("POST", actionPath(run, "plan"), action(run, "complete"), nil) })
	}
	wg.Wait()
	slices.Sort(codes)
	if !slices.Equal(codes, []int{http.StatusOK, http.StatusConflict}) {
		t.Errorf("status codes %v", codes)
	}
	var entries int
	if err := e.owner.QueryRow(context.Background(), "SELECT count(*) FROM audit_log WHERE action = 'process.step_completed'").Scan(&entries); err != nil {
		t.Fatal(err)
	}
	if entries != 1 {
		t.Errorf("%d audit entries, want 1", entries)
	}
}

func TestLosingTheDepartmentHidesTheRun(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	act(e.emil, run, "plan", "claim")
	giveDepartments(e.admin, e.emilID)
	e.emil.expectError(http.StatusNotFound, "not_found", "GET", runPath(run, ""), nil)
	if d := act(e.eva, run, "plan", "claim"); step(d, "plan").ClaimedBy.Id != e.evaID {
		t.Errorf("unexpected step: %+v", step(d, "plan"))
	}
}

func TestProcessAuditEntriesHaveNoTexts(t *testing.T) {
	e := newProcessEnv(t)
	run := startRun(e.eva)
	for _, name := range []string{"claim", "release", "complete", "reopen"} {
		act(e.eva, run, "plan", name)
	}
	d := getRun(e.eva, run)
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, ""), updateOfRun(d, "Geheimer Titel", "2027-07-01"), &d)
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, "/state"), closeRun(d, "cancelled"), nil)
	rows, err := e.owner.Query(context.Background(), "SELECT action, a::text FROM audit_log a WHERE entity_type = 'process_run' ORDER BY id")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var actions []string
	for rows.Next() {
		var name, text string
		if err := rows.Scan(&name, &text); err != nil {
			t.Fatal(err)
		}
		actions = append(actions, name)
		for _, secret := range []string{"Sommerausflug", "Geheimer Titel", "eva"} {
			if strings.Contains(text, secret) {
				t.Errorf("entry contains %q: %s", secret, text)
			}
		}
	}
	want := []string{"process.started", "process.step_claimed", "process.step_released", "process.step_completed", "process.step_reopened", "process.updated", "process.cancelled"}
	if !slices.Equal(actions, want) {
		t.Errorf("actions %v, want %v", actions, want)
	}
}

func TestTakingOverARun(t *testing.T) {
	e := newProcessEnv(t)
	d := act(e.eva, startRun(e.eva), "bus", "claim")
	takeOver := func(d api.ProcessRunDetail) api.TakeOverProcessRunRequest {
		return api.TakeOverProcessRunRequest{Version: d.Run.Version}
	}
	if getRun(e.ben, d).CanTakeOver || getRun(e.eva, d).CanTakeOver || !getRun(e.emil, d).CanTakeOver {
		t.Error("only others in the owning department may take over")
	}
	e.ben.expectError(http.StatusForbidden, "forbidden", "PUT", runPath(d, "/responsible"), takeOver(d))
	e.emil.expectError(http.StatusConflict, "outdated", "PUT", runPath(d, "/responsible"), api.TakeOverProcessRunRequest{Version: d.Run.Version - 1})

	var taken, again api.ProcessRunDetail
	e.emil.mustDo(http.StatusOK, "PUT", runPath(d, "/responsible"), takeOver(d), &taken)
	if taken.Run.Responsible.Id != e.emilID || !taken.CanManage || taken.CanTakeOver {
		t.Errorf("unexpected run: %+v", taken)
	}
	if bus := step(taken, "bus"); !bus.CanAct || bus.ClaimedBy != nil {
		t.Errorf("the step of the responsible person did not move along: %+v", bus)
	}
	e.emil.mustDo(http.StatusOK, "PUT", runPath(d, "/responsible"), takeOver(d), &again)
	if again.Run.Version != taken.Run.Version {
		t.Error("taking over twice counts as a change")
	}
	e.eva.expectError(http.StatusForbidden, "forbidden", "PUT", runPath(d, ""), updateOfRun(taken, "Neu", "2027-06-13"))

	var entries int
	if err := e.owner.QueryRow(context.Background(), "SELECT count(*) FROM audit_log WHERE action = 'process.taken_over'").Scan(&entries); err != nil {
		t.Fatal(err)
	}
	if entries != 1 {
		t.Errorf("%d audit entries, want 1", entries)
	}
	var closed api.ProcessRunDetail
	e.emil.mustDo(http.StatusOK, "PUT", runPath(d, "/state"), closeRun(taken, "cancelled"), &closed)
	if getRun(e.eva, closed).CanTakeOver {
		t.Error("a closed run can be taken over")
	}
	e.eva.expectError(http.StatusConflict, "conflict", "PUT", runPath(d, "/responsible"), takeOver(closed))
}

func mySteps(c *client) []string {
	c.env.t.Helper()
	var list []api.MyProcessStep
	c.mustDo(http.StatusOK, "GET", "/api/my-process-steps", nil, &list)
	out := []string{}
	for _, s := range list {
		out = append(out, fmt.Sprintf("%s/%s %t", s.RunTitle, s.Title, s.Claimed))
	}
	return out
}

func TestMyStepsAreThoseICanDoNow(t *testing.T) {
	e := newProcessEnv(t)
	expect := func(who string, c *client, want ...string) {
		t.Helper()
		if got := mySteps(c); !slices.Equal(got, append([]string{}, want...)) {
			t.Errorf("%s has %v, want %v", who, got, want)
		}
	}
	giveDepartments(e.admin, e.benID, "board", "events")
	run := startRun(e.eva)
	plan, costs, approval := "Sommerausflug/"+stepTitles["plan"], "Sommerausflug/"+stepTitles["costs"], "Sommerausflug/"+stepTitles["approval"]
	expect("eva", e.eva, plan+" false")
	expect("emil", e.emil, plan+" false")
	expect("jo", e.jo)
	expect("admin", e.admin)

	act(e.emil, run, "plan", "claim")
	expect("eva", e.eva)
	expect("emil", e.emil, plan+" true")

	act(e.emil, run, "plan", "complete")
	expect("eva", e.eva, costs+" false")
	act(e.ben, run, "costs", "complete")
	expect("ben, who may not check their own work", e.ben)

	act(e.ben, run, "costs", "reopen")
	act(e.eva, run, "costs", "complete")
	expect("ben", e.ben, approval+" false")
	act(e.ben, run, "approval", "complete")
	expect("eva, who is responsible", e.eva, "Sommerausflug/"+stepTitles["bus"]+" false")
	expect("jo", e.jo, "Sommerausflug/"+stepTitles["invitation"]+" false")

	switchProcesses(e.admin, false)
	expect("eva without the app function", e.eva)
	switchProcesses(e.admin, true)
	d := getRun(e.eva, run)
	e.eva.mustDo(http.StatusOK, "PUT", runPath(d, "/state"), closeRun(d, "cancelled"), nil)
	expect("jo after cancelling", e.jo)
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/my-process-steps", nil)
}

func TestMyStepsCoverAllMyTenants(t *testing.T) {
	e := newProcessEnv(t)
	startRun(e.eva)
	first := e.tenant
	second := addTenant(e.env, "Zweitverein", e.evaID, notAdmin)
	for _, sql := range []string{"INSERT INTO membership_departments (tenant_id, user_id, department_key) SELECT tenant_id, user_id, 'events' FROM memberships WHERE tenant_id = $1", "INSERT INTO tenant_app_functions (tenant_id, app_function, enabled) VALUES ($1, 'processes', true)"} {
		if _, err := e.owner.Exec(context.Background(), sql, second); err != nil {
			t.Fatal(err)
		}
	}
	e.tenant = second
	early := startRequest("Winterausflug")
	early.EventDate = *day("2027-01-30")
	e.eva.mustDo(http.StatusCreated, "POST", "/t/process-runs", early, nil)
	var list []api.MyProcessStep
	e.eva.mustDo(http.StatusOK, "GET", "/api/my-process-steps", nil, &list)
	if len(list) != 2 || list[0].Tenant.Id != second || list[1].Tenant.Id != first {
		t.Errorf("unexpected steps: %+v", list)
	}
	if n := len(mySteps(e.emil)); n != 1 {
		t.Errorf("emil has %d steps, want 1", n)
	}
}
