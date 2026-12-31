package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func addAssignedStep(c *client, d api.TaskDetail, title string, a api.TaskStepAssignment) api.TaskDetail {
	c.env.t.Helper()
	var out api.TaskDetail
	c.mustDo(http.StatusCreated, "POST", taskPath(d, "/steps"), api.AddTaskStepRequest{Version: d.Task.Version, Title: title, Assignment: &a}, &out)
	return out
}

func stepPath(s api.TaskStep) string { return "/steps/" + s.Id.String() }

func checkOf(d api.TaskDetail, i int, done bool) api.UpdateTaskStepRequest {
	return api.UpdateTaskStepRequest{Version: d.Task.Version, Title: d.Steps[i].Title, Done: done}
}

func checkStep(c *client, d api.TaskDetail, i int, done bool) api.TaskDetail {
	c.env.t.Helper()
	return changeTask(c, "PUT", d, stepPath(d.Steps[i]), checkOf(d, i, done))
}

func taskOfZoe(e taskEnv) api.TaskDetail {
	e.t.Helper()
	in := taskInput(e.youth.Id, "Turnier")
	in.ResponsibleId = &e.zoeID
	return createTask(e.zoe, in)
}

func ownStepTitles(t api.MyTask) []string {
	out := []string{}
	for _, s := range t.OwnSteps {
		out = append(out, s.Title)
	}
	return out
}

func expectSteps(t *testing.T, c *client, role api.MyTaskRole, titles ...string) api.MyTask {
	t.Helper()
	own := myTasks(c, "")
	if len(own) != 1 || own[0].Role != role || !slices.Equal(ownStepTitles(own[0]), titles) {
		t.Fatalf("own tasks: %+v, want one as %s with steps %v", own, role, titles)
	}
	return own[0]
}

func TestStepsBelongToPeople(t *testing.T) {
	e := newTaskEnv(t)
	task := createTask(e.zoe, taskInput(e.youth.Id, "Turnier"))
	task = addAssignedStep(e.zoe, task, "Halle", api.TaskStepAssignment{ResponsibleId: &e.maxID, DueDate: day("2027-03-01")})
	task = addStep(e.zoe, task, "Plakat")

	entry := expectSteps(t, e.max, api.Step, "Halle")
	if entry.Task.CanEdit || entry.Deputy || !entry.OwnSteps[0].CanCheck || entry.NextDue == nil || entry.NextDue.Format("2006-01-02") != "2027-03-01" {
		t.Errorf("unexpected entry: %+v", entry)
	}
	seen := getTask(e.max, task)
	if !seen.Steps[0].CanCheck || seen.Steps[1].CanCheck || seen.Steps[0].Responsible == nil || seen.Steps[0].Responsible.Id != e.maxID {
		t.Errorf("steps as max: %+v", seen.Steps)
	}

	task = checkStep(e.max, seen, 0, true)
	if s := task.Steps[0]; !s.Done || s.DoneBy == nil || s.DoneBy.Id != e.maxID || !s.CanCheck || task.Task.Status != "in_progress" {
		t.Errorf("after checking: %+v, status %s", s, task.Task.Status)
	}
	e.max.expectError(http.StatusConflict, "outdated", "PUT", taskPath(task, stepPath(task.Steps[0])), checkOf(seen, 0, false))
	task = checkStep(e.max, task, 0, false)

	rename := checkOf(task, 0, false)
	rename.Title = "Sporthalle"
	moved := checkOf(task, 0, true)
	moved.Assignment = &api.TaskStepAssignment{ResponsibleId: &e.maxID, DueDate: day("2027-04-01")}
	cleared := checkOf(task, 0, true)
	cleared.Assignment = &api.TaskStepAssignment{}
	for _, body := range []api.UpdateTaskStepRequest{rename, moved, cleared} {
		e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, stepPath(task.Steps[0])), body)
	}
	e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, stepPath(task.Steps[1])), checkOf(task, 1, true))
	e.max.expectError(http.StatusForbidden, "forbidden", "DELETE", taskPath(task, stepPath(task.Steps[0])), nil)

	same := checkOf(task, 0, true)
	same.Assignment = &api.TaskStepAssignment{ResponsibleId: &e.maxID, DueDate: day("2027-03-01")}
	task = changeTask(e.max, "PUT", task, stepPath(task.Steps[0]), same)
	task = checkStep(e.zoe, task, 0, false)
	task = checkStep(e.zoe, task, 0, true)
	e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, stepPath(task.Steps[0])), checkOf(task, 0, false))
	if getTask(e.max, task).Steps[0].CanCheck {
		t.Error("max may remove zoe's check")
	}

	task = checkStep(e.zoe, task, 0, false)
	task = changeTask(e.zoe, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "done"})
	e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, stepPath(task.Steps[0])), checkOf(task, 0, true))
	if own := myTasks(e.max, "?closedSince=2000-01-01"); len(own) != 0 {
		t.Errorf("steps of a closed task: %+v", own)
	}
	checkStep(e.zoe, task, 0, true)

	giveAreas(e.admin, e.maxID, e.seniors.Id)
	e.max.expectError(http.StatusNotFound, "not_found", "PUT", taskPath(task, stepPath(task.Steps[0])), checkOf(task, 0, true))
}

func TestStepsFollowTheOffice(t *testing.T) {
	e := newTaskEnv(t)
	other, user := memberWith(e.admin, "tasks.read")
	giveAreas(e.admin, user.Id, e.youth.Id)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: &e.maxID})
	task := taskOfZoe(e)
	task = addAssignedStep(e.zoe, task, "Halle", api.TaskStepAssignment{OfficeId: &office.Id, DueDate: day("2027-03-01")})
	expectSteps(t, e.max, api.Step, "Halle")

	update := func(holder, deputy *int64) {
		t.Helper()
		var out api.Office
		e.admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/offices/%d", office.Id),
			api.UpdateOfficeRequest{Version: office.Version, Name: office.Name, HolderId: holder, DeputyId: deputy}, &out)
		office = out
	}
	update(&user.Id, &e.maxID)
	expectSteps(t, other, api.Step, "Halle")
	expectSteps(t, e.max, api.Step, "Halle")
	update(&user.Id, nil)
	if own := myTasks(e.max, ""); len(own) != 0 {
		t.Errorf("the former holder still has %+v", own)
	}

	update(nil, nil)
	if own := myTasks(other, ""); len(own) != 0 {
		t.Errorf("after vacating the office: %+v", own)
	}
	expectSteps(t, e.zoe, api.Responsible, "Halle")

	update(&user.Id, nil)
	giveAreas(e.admin, user.Id, e.seniors.Id)
	expectSteps(t, e.zoe, api.Responsible, "Halle")
	step := getTask(e.zoe, task).Steps[0]
	if step.Office == nil || step.Responsible == nil || step.Responsible.HasAccess {
		t.Errorf("holder without access: %+v", step)
	}

	closed := changeTask(e.zoe, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "done"})
	if s := closed.Steps[0]; s.Office == nil || s.Responsible != nil || s.Deputy != nil {
		t.Errorf("step of a closed task: %+v", s)
	}
}

func TestOneEntryPerTask(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Turnier")
	in.DueDate = day("2027-01-05")
	task := createTask(e.zoe, in)
	for title, due := range map[string]string{"A": "2027-03-01", "B": "2027-02-01", "C": "2027-04-01"} {
		task = addAssignedStep(e.zoe, task, title, api.TaskStepAssignment{ResponsibleId: &e.maxID, DueDate: day(due)})
	}
	other := taskInput(e.youth.Id, "Plakat")
	other.ResponsibleId, other.DueDate = &e.maxID, day("2027-01-20")
	createTask(e.zoe, other)

	own := myTasks(e.max, "")
	if len(own) != 2 || own[0].Title != "Plakat" || own[1].Role != api.Step || len(own[1].OwnSteps) != 3 || !own[1].NextDue.Equal(day("2027-02-01").Time) {
		t.Fatalf("own tasks: %+v", own)
	}
	if got := myTasks(e.max, "?dueFrom=2027-02-01&dueTo=2027-02-01"); len(got) != 1 || got[0].Title != "Turnier" {
		t.Errorf("by next due date: %+v", got)
	}

	update := updateOfTask(getTask(e.zoe, task))
	update.DeputyId = &e.maxID
	changeTask(e.zoe, "PUT", task, "", update)
	own = myTasks(e.max, "")
	if len(own) != 2 || own[0].Title != "Turnier" || own[0].Role != api.Deputy || len(own[0].OwnSteps) != 3 || !own[0].NextDue.Equal(day("2027-01-05").Time) {
		t.Errorf("as deputy of the task: %+v", own)
	}
}

func TestStepWithoutDateIsDueWithTheTask(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Turnier")
	in.DueDate = day("2027-01-12")
	task := createTask(e.zoe, in)
	task = addAssignedStep(e.zoe, task, "Kisten", api.TaskStepAssignment{ResponsibleId: &e.maxID})
	if entry := expectSteps(t, e.max, api.Step, "Kisten"); entry.NextDue == nil || !entry.NextDue.Equal(day("2027-01-12").Time) {
		t.Errorf("next due: %v, want that of the task", entry.NextDue)
	}

	addAssignedStep(e.zoe, task, "Halle", api.TaskStepAssignment{ResponsibleId: &e.maxID, DueDate: day("2027-02-01")})
	if entry := expectSteps(t, e.max, api.Step, "Kisten", "Halle"); entry.NextDue == nil || !entry.NextDue.Equal(day("2027-01-12").Time) {
		t.Errorf("next due with a later step: %v, want that of the task", entry.NextDue)
	}
}

func TestStepDatesCountWithoutPerson(t *testing.T) {
	e := newTaskEnv(t)
	task := taskOfZoe(e)
	task = addAssignedStep(e.zoe, task, "Halle", api.TaskStepAssignment{DueDate: day("2027-03-01")})
	addStep(e.zoe, task, "Plakat")

	entry := expectSteps(t, e.zoe, api.Responsible, "Halle")
	if entry.NextDue == nil || !entry.NextDue.Equal(day("2027-03-01").Time) || entry.DueDate != nil {
		t.Errorf("unexpected entry: %+v", entry)
	}
	if own := myTasks(e.max, ""); len(own) != 0 {
		t.Errorf("max has %+v", own)
	}
}

func TestOldClientsKeepStepAssignments(t *testing.T) {
	e := newTaskEnv(t)
	task := createTask(e.zoe, taskInput(e.youth.Id, "Turnier"))
	task = addAssignedStep(e.zoe, task, "Halle", api.TaskStepAssignment{ResponsibleId: &e.maxID, DueDate: day("2027-03-01")})

	task = checkStep(e.zoe, task, 0, true)
	if s := task.Steps[0]; !s.Done || s.Responsible == nil || s.Responsible.Id != e.maxID || s.DueDate == nil {
		t.Errorf("step: %+v", s)
	}
	body := checkOf(task, 0, true)
	body.Assignment = &api.TaskStepAssignment{}
	task = changeTask(e.zoe, "PUT", task, stepPath(task.Steps[0]), body)
	if s := task.Steps[0]; s.Responsible != nil || s.DueDate != nil || !s.Done {
		t.Errorf("step after clearing: %+v", s)
	}
}

func TestStepOfficesBlockMoving(t *testing.T) {
	e := newTaskEnv(t)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung"})
	task := createTask(e.admin, taskInput(e.youth.Id, "Turnier"))
	task = addAssignedStep(e.admin, task, "Halle", api.TaskStepAssignment{OfficeId: &office.Id})
	task = addAssignedStep(e.admin, task, "Plakat", api.TaskStepAssignment{ResponsibleId: &e.maxID})

	move := updateOfTask(task)
	move.AreaId, move.ResponsibleId = &e.seniors.Id, nil
	var refused api.Error
	status := e.admin.do("PUT", taskPath(task, ""), move, &refused)
	if want := "Der Teilschritt „Halle“ gehört zu einem Amt eines anderen Bereichs. Bitte ordne ihn zuerst neu zu."; status != http.StatusBadRequest || refused.Message != want {
		t.Fatalf("moving: %d %s", status, refused.Message)
	}
	task = checkStep(e.admin, task, 0, true)
	move.Version = task.Task.Version
	moved := changeTask(e.admin, "PUT", task, "", move)
	// The finished step keeps its office, so sending it back unchanged must still work.
	rename := checkOf(moved, 0, true)
	rename.Title, rename.Assignment = "Sporthalle", &api.TaskStepAssignment{OfficeId: &office.Id}
	changeTask(e.admin, "PUT", moved, stepPath(moved.Steps[0]), rename)
}

func TestStepAssignmentsAreChecked(t *testing.T) {
	e := newTaskEnv(t)
	bare, user := memberWith(e.admin)
	giveAreas(e.admin, user.Id, e.youth.Id)
	foreign := createOffice(e.admin, e.seniors.Id, api.OfficeInput{Name: "Seniorenleitung"})
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung"})
	task := createTask(e.zoe, taskInput(e.youth.Id, "Turnier"))
	task = addStep(e.zoe, task, "Halle")

	for _, a := range []api.TaskStepAssignment{
		{OfficeId: &foreign.Id},
		{ResponsibleId: &user.Id},
		{OfficeId: &office.Id, ResponsibleId: &e.maxID},
	} {
		e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", taskPath(task, "/steps"), api.AddTaskStepRequest{Version: task.Task.Version, Title: "Neu", Assignment: &a})
		body := checkOf(task, 0, false)
		body.Assignment = &a
		e.zoe.expectError(http.StatusBadRequest, "invalid", "PUT", taskPath(task, stepPath(task.Steps[0])), body)
	}
	bare.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, stepPath(task.Steps[0])), checkOf(task, 0, true))

	addAssignedStep(e.zoe, task, "Plakat", api.TaskStepAssignment{OfficeId: &office.Id})
	e.admin.expectError(http.StatusConflict, "conflict", "DELETE", fmt.Sprintf("/t/offices/%d", office.Id), nil)
}
