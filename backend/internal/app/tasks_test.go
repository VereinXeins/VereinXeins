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

func switchTasks(operator *client, enabled bool) {
	operator.env.t.Helper()
	operator.mustDo(http.StatusOK, "PUT", appFunctionPath(operator.env.tenant, "/tasks"), api.UpdateAppFunctionRequest{Enabled: enabled}, nil)
}

func taskInput(areaID int64, title string) api.TaskInput {
	return api.TaskInput{Title: title, AreaId: &areaID, Priority: "normal"}
}

func createTask(c *client, in api.TaskInput) api.TaskDetail {
	c.env.t.Helper()
	var d api.TaskDetail
	c.mustDo(http.StatusCreated, "POST", "/t/tasks", in, &d)
	return d
}

func taskPath(d api.TaskDetail, rest string) string { return "/t/tasks/" + d.Task.Id.String() + rest }

// changeTask decodes into a new value, because fields missing in the answer would keep their old content.
func changeTask(c *client, method string, d api.TaskDetail, rest string, body any) api.TaskDetail {
	c.env.t.Helper()
	var out api.TaskDetail
	c.mustDo(http.StatusOK, method, taskPath(d, rest), body, &out)
	return out
}

func getTask(c *client, d api.TaskDetail) api.TaskDetail {
	return changeTask(c, "GET", d, "", nil)
}

func addStep(c *client, d api.TaskDetail, title string) api.TaskDetail {
	c.env.t.Helper()
	var out api.TaskDetail
	c.mustDo(http.StatusCreated, "POST", taskPath(d, "/steps"), api.AddTaskStepRequest{Version: d.Task.Version, Title: title}, &out)
	return out
}

func comment(c *client, d api.TaskDetail, text string) api.TaskDetail {
	c.env.t.Helper()
	var out api.TaskDetail
	c.mustDo(http.StatusCreated, "POST", taskPath(d, "/comments"), api.AddTaskCommentRequest{Text: text}, &out)
	return out
}

func updateOfTask(d api.TaskDetail) api.UpdateTaskRequest {
	out := api.UpdateTaskRequest{
		Version: d.Task.Version, Title: d.Task.Title, Description: d.Description, AreaId: &d.Task.Area.Id, DueDate: d.Task.DueDate, Priority: d.Task.Priority,
	}
	if d.Task.Office != nil {
		out.OfficeId = &d.Task.Office.Id
	}
	if d.Task.Responsible != nil {
		out.ResponsibleId = &d.Task.Responsible.Id
	}
	if d.Task.Deputy != nil {
		out.DeputyId = &d.Task.Deputy.Id
	}
	return out
}

func taskTitles(c *client, query string) []string {
	c.env.t.Helper()
	var list []api.Task
	c.mustDo(http.StatusOK, "GET", "/t/tasks"+query, nil, &list)
	out := []string{}
	for _, task := range list {
		out = append(out, task.Title)
	}
	return out
}

func myTasks(c *client, query string) []api.MyTask {
	c.env.t.Helper()
	var list []api.MyTask
	c.mustDo(http.StatusOK, "GET", "/api/my-tasks"+query, nil, &list)
	return list
}

type taskRequest struct {
	method, path string
	body         any
}

// taskEdits are valid requests to every endpoint that changes a task with at least one step.
func taskEdits(d api.TaskDetail) []taskRequest {
	version, step := d.Task.Version, "/steps/"+d.Steps[0].Id.String()
	return []taskRequest{
		{"PUT", "", updateOfTask(d)},
		{"PUT", "/status", api.UpdateTaskStatusRequest{Version: version, Status: "done"}},
		{"POST", "/steps", api.AddTaskStepRequest{Version: version, Title: "Neu"}},
		{"PUT", step, api.UpdateTaskStepRequest{Version: version, Title: "Neu", Done: true}},
		{"DELETE", step, nil},
		{"PUT", "/step-order", api.OrderTaskStepsRequest{Version: version, StepIds: []uuid.UUID{d.Steps[0].Id}}},
	}
}

func expectTaskHidden(c *client, d api.TaskDetail) {
	c.env.t.Helper()
	for _, r := range append(taskEdits(d), taskRequest{"GET", "", nil}, taskRequest{"POST", "/comments", api.AddTaskCommentRequest{Text: "Hallo"}}) {
		c.expectError(http.StatusNotFound, "not_found", r.method, taskPath(d, r.path), r.body)
	}
}

func day(s string) *openapi_types.Date {
	d, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return &openapi_types.Date{Time: d}
}

// giveAreas replaces the areas of a contributor.
func giveAreas(admin *client, userID int64, areaIDs ...int64) {
	admin.env.t.Helper()
	u := getUser(admin, userID)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", userID), api.UpdateUserRequest{
		Version: u.Version, DisplayName: u.DisplayName, Admin: u.Admin, Active: true, Departments: u.Departments, AreaIds: append([]int64{}, areaIDs...),
	}, nil)
}

type taskEnv struct {
	*env
	admin, zoe, max *client
	zoeID, maxID    int64
	youth, seniors  api.Area
}

// newTaskEnv has the app function on and two contributors who may read and create tasks: zoe in both areas, max only in the first.
func newTaskEnv(t *testing.T) taskEnv {
	t.Helper()
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchTasks(admin, true)
	te := taskEnv{env: e, admin: admin, youth: createArea(admin, "Jugend"), seniors: createArea(admin, "Senioren")}
	var zoe, max api.User
	te.zoe, zoe = signIn(admin, "zoe", notAdmin)
	te.max, max = signIn(admin, "max", notAdmin)
	te.zoeID, te.maxID = zoe.Id, max.Id
	for _, id := range []int64{te.zoeID, te.maxID} {
		giveDepartments(admin, id, "youth")
	}
	giveAreas(admin, te.zoeID, te.youth.Id, te.seniors.Id)
	giveAreas(admin, te.maxID, te.youth.Id)
	return te
}

func TestTasksNeedTheAppFunction(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Halle buchen")
	in.ResponsibleId = ptr(adminID(e.admin))
	task := addStep(e.admin, createTask(e.admin, in), "Anrufen")
	if n := len(myTasks(e.admin, "")); n != 1 {
		t.Fatalf("%d own tasks, want 1", n)
	}
	switchTasks(e.admin, false)

	expectTaskHidden(e.admin, task)
	version := task.Task.Version
	for _, r := range []taskRequest{
		{"GET", "/t/tasks", nil},
		{"POST", "/t/tasks", taskInput(e.youth.Id, "Neu")},
		{"GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.youth.Id), nil},
		{"GET", fmt.Sprintf("/t/task-offices?areaId=%d", e.youth.Id), nil},
		{"PUT", taskPath(task, "/status"), api.UpdateTaskStatusRequest{Version: version, Status: "waiting"}},
		{"POST", taskPath(task, "/steps"), api.AddTaskStepRequest{Version: version, Title: "  "}},
		{"POST", taskPath(task, "/comments"), api.AddTaskCommentRequest{Text: "  "}},
	} {
		e.admin.expectError(http.StatusNotFound, "not_found", r.method, r.path, r.body)
	}
	if n := len(myTasks(e.admin, "")); n != 0 {
		t.Errorf("%d own tasks although the app function is off", n)
	}

	switchTasks(e.admin, true)
	if got := taskTitles(e.admin, ""); len(got) != 1 {
		t.Errorf("tasks after switching on again: %v", got)
	}
}

func TestContributorsEditOnlyTheirTasks(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Halle buchen")
	in.ResponsibleId = &e.zoeID
	task := addStep(e.admin, createTask(e.admin, in), "Anrufen")
	version := task.Task.Version
	seen := getTask(e.max, task)
	if seen.Task.CanEdit {
		t.Error("max may edit a task of zoe")
	}
	for _, r := range taskEdits(task) {
		e.max.expectError(http.StatusForbidden, "forbidden", r.method, taskPath(task, r.path), r.body)
	}
	if got := comment(e.max, task, "Ich habe den Schlüssel."); len(got.Comments) != 1 || got.Comments[0].Author.Id != e.maxID || got.Task.Version != version {
		t.Errorf("unexpected comment: %+v", got)
	}

	change := updateOfTask(task)
	change.DeputyId = &e.maxID
	task = changeTask(e.zoe, "PUT", task, "", change)
	if !getTask(e.max, task).Task.CanEdit {
		t.Error("the deputy may not edit")
	}
	own := createTask(e.max, taskInput(e.youth.Id, "Trikots"))
	if !own.Task.CanEdit || own.CreatedBy.Id != e.maxID {
		t.Errorf("unexpected own task: %+v", own)
	}
	handedOver := updateOfTask(own)
	handedOver.ResponsibleId = &e.zoeID
	own = changeTask(e.max, "PUT", own, "", handedOver)
	if !getTask(e.max, own).Task.CanEdit {
		t.Error("the creator lost the right to edit")
	}
}

func TestTasksOfForeignAreasAreHidden(t *testing.T) {
	e := newTaskEnv(t)
	task := addStep(e.zoe, createTask(e.zoe, taskInput(e.seniors.Id, "Ausflug")), "Bus")
	own := createTask(e.max, taskInput(e.youth.Id, "Trikots"))

	if got := taskTitles(e.max, "?includeClosed=true"); !slices.Equal(got, []string{"Trikots"}) {
		t.Errorf("max sees %v", got)
	}
	expectTaskHidden(e.max, task)
	e.max.expectError(http.StatusForbidden, "forbidden", "POST", "/t/tasks", taskInput(e.seniors.Id, "Neu"))
	e.max.expectError(http.StatusForbidden, "forbidden", "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.seniors.Id), nil)
	moved := updateOfTask(own)
	moved.AreaId = &e.seniors.Id
	e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(own, ""), moved)

	var people []api.UserRef
	e.zoe.mustDo(http.StatusOK, "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.seniors.Id), nil, &people)
	if len(people) != 2 || people[0].DisplayName != "Ada Admin" || people[1].Id != e.zoeID {
		t.Errorf("assignees = %+v", people)
	}
	in := taskInput(e.seniors.Id, "Neu")
	in.ResponsibleId = &e.maxID
	e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)
}

func TestTasksOfForeignTenantsAreHidden(t *testing.T) {
	e := newTaskEnv(t)
	task := addStep(e.admin, createTask(e.admin, taskInput(e.youth.Id, "Halle buchen")), "Anrufen")
	second := addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	e.zoe.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(second, "tasks"), nil)

	e.tenant = second
	switchTasks(e.admin, true)
	if got := taskTitles(e.admin, ""); len(got) != 0 {
		t.Errorf("tasks of the first tenant are visible in the second: %v", got)
	}
	expectTaskHidden(e.admin, task)
	e.admin.expectError(http.StatusNotFound, "not_found", "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.youth.Id), nil)
	e.admin.expectError(http.StatusNotFound, "not_found", "POST", "/t/tasks", taskInput(e.youth.Id, "Neu"))
	area := createArea(e.admin, "Jugend")
	in := taskInput(area.Id, "Neu")
	in.ResponsibleId = &e.zoeID
	e.admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)
}

func TestLosingAnAreaHidesOwnTasks(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Trikots")
	in.DeputyId = &e.maxID
	task := addStep(e.max, createTask(e.max, in), "Größen abfragen")
	giveAreas(e.admin, e.maxID)

	expectTaskHidden(e.max, task)
	if all, own := taskTitles(e.max, ""), myTasks(e.max, ""); len(all) != 0 || len(own) != 0 {
		t.Errorf("max still sees %v and %v", all, own)
	}
	e.max.expectError(http.StatusForbidden, "forbidden", "POST", "/t/tasks", taskInput(e.youth.Id, "Neu"))
	e.max.expectError(http.StatusForbidden, "forbidden", "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.youth.Id), nil)

	task = getTask(e.admin, task)
	if task.Task.Deputy.HasAccess {
		t.Error("the deputy still counts as having access")
	}
	promoted := updateOfTask(task)
	promoted.ResponsibleId, promoted.DeputyId = &e.maxID, nil
	e.admin.expectError(http.StatusBadRequest, "invalid", "PUT", taskPath(task, ""), promoted)
	kept := updateOfTask(task)
	kept.ResponsibleId = &e.zoeID
	changeTask(e.admin, "PUT", task, "", kept)
}

func TestTaskVersionConflicts(t *testing.T) {
	e := newTaskEnv(t)
	task := addStep(e.admin, addStep(e.admin, createTask(e.admin, taskInput(e.youth.Id, "Halle buchen")), "Anrufen"), "Bezahlen")
	old := task.Task.Version
	change := updateOfTask(task)
	change.Title = "Halle reservieren"
	task = changeTask(e.admin, "PUT", task, "", change)
	if task.Task.Version != old+1 {
		t.Fatalf("version = %d, want %d", task.Task.Version, old+1)
	}
	task = changeTask(e.admin, "PUT", task, "", change)
	if task.Task.Version != old+1 {
		t.Error("saving the same again raised the version")
	}

	change.Title = "Halle absagen"
	first, second := task.Steps[0].Id, task.Steps[1].Id
	for _, r := range []struct {
		method, path string
		body         any
	}{
		{"PUT", "", change},
		{"PUT", "/status", api.UpdateTaskStatusRequest{Version: old, Status: "done"}},
		{"POST", "/steps", api.AddTaskStepRequest{Version: old, Title: "Neu"}},
		{"PUT", "/steps/" + first.String(), api.UpdateTaskStepRequest{Version: old, Title: "Anrufen", Done: true}},
		{"PUT", "/step-order", api.OrderTaskStepsRequest{Version: old, StepIds: []uuid.UUID{second, first}}},
	} {
		e.admin.expectError(http.StatusConflict, "outdated", r.method, taskPath(task, r.path), r.body)
	}
	if n := auditCount(e.env, "task.updated"); n != 1 {
		t.Errorf("%d updates recorded, want 1", n)
	}
}

func TestTaskSteps(t *testing.T) {
	e := newTaskEnv(t)
	task := createTask(e.admin, taskInput(e.youth.Id, "Turnier"))
	for _, title := range []string{"Halle", "Einladung", "Pokale"} {
		task = addStep(e.admin, task, title)
	}
	a, b, c := task.Steps[0].Id, task.Steps[1].Id, task.Steps[2].Id
	order := func(status int, ids ...uuid.UUID) {
		t.Helper()
		e.admin.mustDo(status, "PUT", taskPath(task, "/step-order"), api.OrderTaskStepsRequest{Version: task.Task.Version, StepIds: ids}, nil)
		task = getTask(e.admin, task)
	}
	order(http.StatusOK, c, a, b)
	order(http.StatusBadRequest, a, b)
	order(http.StatusBadRequest, a, a, b)
	if *task.Task.NextStep != "Pokale" {
		t.Errorf("next step = %q", *task.Task.NextStep)
	}

	step := func(id uuid.UUID, title string, done bool) {
		t.Helper()
		task = changeTask(e.admin, "PUT", task, "/steps/"+id.String(), api.UpdateTaskStepRequest{Version: task.Task.Version, Title: title, Done: done})
	}
	step(c, "Pokale bestellen", true)
	if s := task.Steps[0]; s.Title != "Pokale bestellen" || !s.Done || s.DoneBy.DisplayName != "Ada Admin" {
		t.Errorf("unexpected step: %+v", s)
	}
	if task.Task.Status != "in_progress" || task.Task.StepsDone != 1 || task.Task.StepsTotal != 3 || *task.Task.NextStep != "Halle" {
		t.Errorf("unexpected task: %+v", task.Task)
	}
	step(c, "Pokale bestellen", false)
	if s := task.Steps[0]; s.Done || s.DoneBy != nil {
		t.Errorf("step is still done: %+v", s)
	}
	task = changeTask(e.admin, "DELETE", task, "/steps/"+a.String(), nil)
	e.admin.expectError(http.StatusNotFound, "not_found", "DELETE", taskPath(task, "/steps/"+a.String()), nil)
	other := addStep(e.admin, createTask(e.admin, taskInput(e.youth.Id, "Andere")), "Fremd")
	e.admin.expectError(http.StatusNotFound, "not_found", "DELETE", taskPath(task, "/steps/"+other.Steps[0].Id.String()), nil)
	task = addStep(e.admin, task, "Aufräumen")
	if len(task.Steps) != 3 || task.Steps[2].Title != "Aufräumen" {
		t.Errorf("unexpected steps: %+v", task.Steps)
	}
	e.admin.expectError(http.StatusBadRequest, "invalid", "POST", taskPath(task, "/steps"), api.AddTaskStepRequest{Version: task.Task.Version, Title: "  "})
}

func TestTaskStatus(t *testing.T) {
	e := newTaskEnv(t)
	task := createTask(e.admin, taskInput(e.youth.Id, "Neuaufnahme"))
	set := func(status api.TaskStatus, waitingFor, waitingWhat *string) {
		t.Helper()
		task = changeTask(e.admin, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: status, WaitingFor: waitingFor, WaitingWhat: waitingWhat})
	}
	e.admin.expectError(http.StatusBadRequest, "invalid", "PUT", taskPath(task, "/status"),
		api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "waiting", WaitingFor: ptr("  ")})
	set("waiting", ptr("Familie Lustig"), ptr("SEPA-Mandat"))
	if *task.Task.WaitingFor != "Familie Lustig" || *task.Task.WaitingWhat != "SEPA-Mandat" {
		t.Errorf("unexpected task: %+v", task.Task)
	}
	set("done", ptr("ignoriert"), nil)
	if task.Task.WaitingFor != nil || task.ClosedAt == nil {
		t.Errorf("unexpected finished task: %+v", task)
	}
	if got := taskTitles(e.admin, ""); len(got) != 0 {
		t.Errorf("finished tasks are listed: %v", got)
	}
	if got := taskTitles(e.admin, "?includeClosed=true"); len(got) != 1 {
		t.Errorf("finished tasks are missing: %v", got)
	}
	set("open", nil, nil)
	if task.ClosedAt != nil {
		t.Error("a reopened task still counts as closed")
	}
}

func TestTaskReferences(t *testing.T) {
	e := newTaskEnv(t)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendwart"})
	foreign := createOffice(e.admin, e.seniors.Id, api.OfficeInput{Name: "Seniorenwart"})
	in := taskInput(e.youth.Id, "Turnier")
	in.OfficeId, in.ResponsibleId, in.DeputyId = &foreign.Id, &e.maxID, &e.zoeID
	e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)
	in.OfficeId, in.DeputyId = &office.Id, &e.maxID
	e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)
	in.DeputyId = &e.zoeID
	task := createTask(e.zoe, in)

	e.admin.expectError(http.StatusConflict, "conflict", "DELETE", fmt.Sprintf("/t/offices/%d", office.Id), nil)

	setActive(e.admin, getUser(e.admin, e.maxID), false)
	task = getTask(e.zoe, task)
	if r := task.Task.Responsible; r == nil || r.HasAccess || r.DisplayName != "max" {
		t.Errorf("unexpected responsible person: %+v", r)
	}
	change := updateOfTask(task)
	change.Title = "Turnier planen"
	task = changeTask(e.zoe, "PUT", task, "", change)
	change = updateOfTask(task)
	change.AreaId, change.OfficeId = &e.seniors.Id, nil
	e.zoe.expectError(http.StatusBadRequest, "invalid", "PUT", taskPath(task, ""), change)

	change = updateOfTask(task)
	change.OfficeId = nil
	e.zoe.mustDo(http.StatusOK, "PUT", taskPath(task, ""), change, nil)
	e.admin.mustDo(http.StatusNoContent, "DELETE", fmt.Sprintf("/t/offices/%d", office.Id), nil, nil)
}

func TestTasksOfDeactivatedAreas(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Turnier")
	in.ResponsibleId, in.DeputyId = &e.zoeID, ptr(adminID(e.admin))
	task := createTask(e.zoe, in)
	e.admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/areas/%d", e.youth.Id), api.UpdateAreaRequest{Version: e.youth.Version, Name: "Jugend", Active: false}, nil)

	e.zoe.expectError(http.StatusNotFound, "not_found", "GET", taskPath(task, ""), nil)
	if a, z := len(myTasks(e.admin, "")), len(myTasks(e.zoe, "")); a != 0 || z != 0 {
		t.Errorf("own tasks in a deactivated area: %d and %d", a, z)
	}
	seen := getTask(e.admin, task)
	if seen.Task.Area.Active || seen.Task.Responsible.HasAccess {
		t.Errorf("unexpected task: %+v", seen.Task)
	}
	e.admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", taskInput(e.youth.Id, "Neu"))
	e.admin.mustDo(http.StatusOK, "PUT", taskPath(task, "/status"), api.UpdateTaskStatusRequest{Version: seen.Task.Version, Status: "discarded"}, nil)
}

func TestMyTasksCoverAllTenants(t *testing.T) {
	e := newTaskEnv(t)
	first := e.tenant
	me := adminID(e.admin)
	create := func(area int64, title, due string, responsible, deputy *int64) api.TaskDetail {
		t.Helper()
		in := taskInput(area, title)
		in.ResponsibleId, in.DeputyId = responsible, deputy
		if due != "" {
			in.DueDate = day(due)
		}
		return createTask(e.admin, in)
	}
	create(e.youth.Id, "Später", "2027-03-01", &me, nil)
	create(e.youth.Id, "Ohne Frist", "", &me, nil)
	create(e.youth.Id, "Von Zoe", "2027-01-01", &e.zoeID, nil)
	finished := create(e.youth.Id, "Fertig", "2027-01-01", &me, nil)
	e.admin.mustDo(http.StatusOK, "PUT", taskPath(finished, "/status"), api.UpdateTaskStatusRequest{Version: 1, Status: "done"}, nil)

	second := addTenant(e.env, "Bezirk Mitte", me, isAdmin)
	e.tenant = second
	switchTasks(e.admin, true)
	area := createArea(e.admin, "Spielbetrieb")
	addStep(e.admin, create(area.Id, "Als Vertretung", "2027-02-01", nil, &me), "Anrufen")
	third := addTenant(e.env, "Ohne App-Funktion", me, isAdmin)

	titles := func(query string) []string {
		out := []string{}
		for _, task := range myTasks(e.admin, query) {
			out = append(out, task.Title)
		}
		return out
	}
	if got := titles(""); !slices.Equal(got, []string{"Als Vertretung", "Später", "Ohne Frist"}) {
		t.Fatalf("own tasks = %v", got)
	}
	list := myTasks(e.admin, "")
	if got := list[0]; !got.Deputy || got.Tenant.Id != second || got.Tenant.Name != "Bezirk Mitte" || got.Area.Name != "Spielbetrieb" ||
		got.DueDate.String() != "2027-02-01" || got.StepsTotal != 1 || *got.NextStep != "Anrufen" {
		t.Errorf("unexpected task: %+v", got)
	}
	if list[1].Tenant.Id != first || list[1].Deputy {
		t.Errorf("unexpected task: %+v", list[1])
	}
	for query, want := range map[string][]string{
		"?dueFrom=2027-02-01&dueTo=2027-02-28": {"Als Vertretung"},
		"?dueFrom=2027-02-02":                  {"Später"},
		"?dueTo=2027-03-01":                    {"Als Vertretung", "Später"},
	} {
		if got := titles(query); !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", query, got, want)
		}
	}
	e.admin.expectError(http.StatusBadRequest, "invalid", "GET", "/api/my-tasks?dueFrom=2027-02-02&dueTo=2027-02-01", nil)
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/my-tasks", nil)
	if n := len(myTasks(e.zoe, "")); n != 1 {
		t.Errorf("zoe has %d tasks, want 1", n)
	}

	for _, tenant := range []uuid.UUID{second, third} {
		if _, err := e.owner.Exec(context.Background(), "UPDATE tenants SET active = false WHERE id = $1", tenant); err != nil {
			t.Fatal(err)
		}
	}
	if got := titles(""); slices.Contains(got, "Als Vertretung") {
		t.Errorf("tasks of a suspended tenant are listed: %v", got)
	}
}

func TestTaskAuditHasNoTexts(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Geheim-Titel")
	in.Description = "Geheim-Text"
	task := addStep(e.admin, createTask(e.admin, in), "Geheim-Schritt")
	comment(e.admin, task, "Geheim-Kommentar")
	e.admin.mustDo(http.StatusOK, "PUT", taskPath(task, "/status"),
		api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "waiting", WaitingFor: ptr("Geheim-Person")}, nil)

	var page api.AuditPage
	e.admin.mustDo(http.StatusOK, "GET", "/t/audit", nil, &page)
	var recorded int
	for _, entry := range page.Entries {
		if !strings.HasPrefix(entry.Action, "task.") {
			continue
		}
		recorded++
		if text := fmt.Sprintf("%+v", entry); strings.Contains(text, "Geheim") {
			t.Errorf("text in the log: %s", text)
		}
	}
	if recorded != 4 {
		t.Errorf("%d entries, want 4", recorded)
	}
}
