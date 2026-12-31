package app_test

import (
	"fmt"
	"net/http"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

// officeTask creates an office in the youth area and a task that only names it.
func officeTask(e taskEnv, holder, deputy *int64) (api.Office, api.TaskDetail) {
	e.t.Helper()
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: holder, DeputyId: deputy})
	in := taskInput(e.youth.Id, "Halle buchen")
	in.OfficeId = &office.Id
	return office, createTask(e.admin, in)
}

func expectOwnTask(t *testing.T, c *client, role api.MyTaskRole) {
	t.Helper()
	own := myTasks(c, "")
	if len(own) != 1 || own[0].Role != role || own[0].Deputy != (role == api.Deputy) || !own[0].Task.CanEdit || !own[0].Task.OfficeInCharge {
		t.Fatalf("own tasks: %+v, want one as %s", own, role)
	}
}

func taskOffices(c *client, areaID int64) (list []api.TaskOfficeOption) {
	c.env.t.Helper()
	c.mustDo(http.StatusOK, "GET", fmt.Sprintf("/t/task-offices?areaId=%d", areaID), nil, &list)
	return list
}

func TestOfficesOfAnAreaForTasks(t *testing.T) {
	e := newTaskEnv(t)
	vacant := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Zeugwart"})
	taken := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "jugendleitung", HolderId: &e.zoeID, DeputyId: &e.maxID})
	createOffice(e.admin, e.seniors.Id, api.OfficeInput{Name: "Seniorenwart"})
	want := []api.TaskOfficeOption{
		{Id: taken.Id, Name: taken.Name, Holder: taken.Holder, Deputy: taken.Deputy},
		{Id: vacant.Id, Name: vacant.Name},
	}
	reader, user := memberWith(e.admin, "tasks.read")
	giveAreas(e.admin, user.Id, e.youth.Id)
	manager, _ := memberWith(e.admin, "tasks.manage")
	for name, c := range map[string]*client{"reader of the area": reader, "manager without areas": manager} {
		if got := taskOffices(c, e.youth.Id); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %+v, want %+v", name, got, want)
		}
	}

	path := fmt.Sprintf("/t/task-offices?areaId=%d", e.youth.Id)
	reader.expectError(http.StatusForbidden, "forbidden", "GET", fmt.Sprintf("/t/task-offices?areaId=%d", e.seniors.Id), nil)
	bare, user := memberWith(e.admin)
	giveAreas(e.admin, user.Id, e.youth.Id)
	bare.expectMissing("Aufgaben lesen", "GET", path, nil)

	deactivateArea(e.admin, e.youth)
	reader.expectError(http.StatusForbidden, "forbidden", "GET", path, nil)
	if got := taskOffices(manager, e.youth.Id); len(got) != 2 {
		t.Errorf("offices of the inactive area: %+v", got)
	}

	second := addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	reader.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(second, fmt.Sprintf("task-offices?areaId=%d", e.youth.Id)), nil)
	e.tenant = second
	switchTasks(e.admin, true)
	e.admin.expectError(http.StatusNotFound, "not_found", "GET", path, nil)
}

func TestTasksFollowTheOffice(t *testing.T) {
	e := newTaskEnv(t)
	office, task := officeTask(e, &e.zoeID, &e.maxID)
	expectOwnTask(t, e.zoe, api.Responsible)
	expectOwnTask(t, e.max, api.Deputy)

	e.admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/offices/%d", office.Id),
		api.UpdateOfficeRequest{Version: office.Version, Name: office.Name, HolderId: &e.maxID}, nil)
	if own := myTasks(e.zoe, ""); len(own) != 0 {
		t.Errorf("the former holder still has %+v", own)
	}
	expectOwnTask(t, e.max, api.Responsible)
	e.zoe.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, "/status"),
		api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "done"})
	if got := getTask(e.admin, task).Task; got.Version != task.Task.Version || got.Responsible == nil || got.Responsible.Id != e.maxID || got.Deputy != nil {
		t.Errorf("task after the office changed hands: %+v", got)
	}
}

func TestPersonCountsBeforeOffice(t *testing.T) {
	e := newTaskEnv(t)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: &e.zoeID})
	in := taskInput(e.youth.Id, "Halle buchen")
	in.OfficeId, in.ResponsibleId = &office.Id, &e.maxID
	task := createTask(e.admin, in)

	if task.Task.OfficeInCharge || task.Task.Responsible == nil || task.Task.Responsible.Id != e.maxID {
		t.Errorf("unexpected task: %+v", task.Task)
	}
	if own := myTasks(e.zoe, ""); len(own) != 0 {
		t.Errorf("the holder has %+v", own)
	}
	if own := myTasks(e.max, ""); len(own) != 1 || own[0].Role != api.Responsible {
		t.Errorf("the named person has %+v", own)
	}
}

func TestOfficeDeputyBeatsStoredDeputy(t *testing.T) {
	e := newTaskEnv(t)
	other, user := memberWith(e.admin, "tasks.read")
	giveAreas(e.admin, user.Id, e.youth.Id)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: &e.zoeID, DeputyId: &e.maxID})
	in := taskInput(e.youth.Id, "Halle buchen")
	in.OfficeId, in.DeputyId = &office.Id, &user.Id
	task := createTask(e.admin, in)

	if got := task.Task.Deputy; got == nil || got.Id != e.maxID {
		t.Errorf("deputy: %+v, want the one of the office", got)
	}
	expectOwnTask(t, e.max, api.Deputy)
	if own := myTasks(other, ""); len(own) != 0 || getTask(other, task).Task.CanEdit {
		t.Errorf("the stored deputy still counts: %+v", own)
	}
}

func TestStoredDeputyCountsWhereTheOfficeHasNone(t *testing.T) {
	e := newTaskEnv(t)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: &e.zoeID})
	in := taskInput(e.youth.Id, "Halle buchen")
	in.OfficeId, in.DeputyId = &office.Id, &e.maxID
	createTask(e.admin, in)

	expectOwnTask(t, e.zoe, api.Responsible)
	expectOwnTask(t, e.max, api.Deputy)
}

func TestStoredDeputyWhoHoldsTheOfficeAppearsOnce(t *testing.T) {
	e := newTaskEnv(t)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: &e.zoeID})
	in := taskInput(e.youth.Id, "Halle buchen")
	in.OfficeId, in.DeputyId = &office.Id, &e.zoeID
	task := createTask(e.admin, in)

	if got := task.Task; got.Responsible == nil || got.Responsible.Id != e.zoeID || got.Deputy != nil {
		t.Errorf("unexpected task: %+v", got)
	}
	expectOwnTask(t, e.zoe, api.Responsible)
}

func TestClosedSinceStartsAtTheGermanDay(t *testing.T) {
	e := newTaskEnv(t)
	task := createTask(e.zoe, taskInput(e.youth.Id, "Plakat"))
	changeTask(e.zoe, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "done"})
	if _, err := e.owner.Exec(t.Context(), `UPDATE tasks.tasks SET closed_at = '2026-07-15 00:30 Europe/Berlin' WHERE id = $1`, task.Task.Id); err != nil {
		t.Fatal(err)
	}
	for since, want := range map[string]int{"2026-07-15": 1, "2026-07-16": 0} {
		if got := taskTitles(e.zoe, "?closedSince="+since); len(got) != want {
			t.Errorf("closed since %s: %v, want %d", since, got, want)
		}
	}
}

func TestVacantOffice(t *testing.T) {
	e := newTaskEnv(t)
	_, task := officeTask(e, nil, nil)
	if got := task.Task; got.Responsible != nil || got.Deputy != nil || !got.OfficeInCharge || got.Office == nil {
		t.Errorf("unexpected task: %+v", got)
	}
}

func TestClosedTasksNameOnlyTheOffice(t *testing.T) {
	e := newTaskEnv(t)
	_, task := officeTask(e, &e.zoeID, &e.maxID)
	done := changeTask(e.zoe, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "done"})

	if got := done.Task; got.Office == nil || got.Responsible != nil || got.Deputy != nil || !got.OfficeInCharge || !got.CanEdit {
		t.Errorf("closed task: %+v", got)
	}
	if own := myTasks(e.zoe, ""); len(own) != 0 {
		t.Errorf("closed tasks without closedSince: %+v", own)
	}
	yesterday := time.Now().AddDate(0, 0, -1).Format(time.DateOnly)
	if own := myTasks(e.zoe, "?closedSince="+yesterday); len(own) != 1 || own[0].Role != api.Responsible || own[0].Task.Responsible != nil {
		t.Errorf("closed tasks since yesterday: %+v", own)
	}
	changeTask(e.zoe, "PUT", done, "/status", api.UpdateTaskStatusRequest{Version: done.Task.Version, Status: "open"})
}

func TestClosedTasksKeepTheirStoredDeputy(t *testing.T) {
	e := newTaskEnv(t)
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendleitung", HolderId: &e.zoeID})
	in := taskInput(e.youth.Id, "Halle buchen")
	in.OfficeId, in.DeputyId = &office.Id, &e.maxID
	task := createTask(e.admin, in)
	task = changeTask(e.admin, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "done"})

	rename := updateOfTask(task)
	rename.Title = "Halle gebucht"
	task = changeTask(e.admin, "PUT", task, "", rename)
	reopened := changeTask(e.admin, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: "open"})
	if got := reopened.Task.Deputy; got == nil || got.Id != e.maxID {
		t.Errorf("deputy after renaming the closed task: %+v, want the stored one", got)
	}
}

func TestPeopleInChargeNeedTheRightToRead(t *testing.T) {
	e := newTaskEnv(t)
	bare, user := memberWith(e.admin)
	giveAreas(e.admin, user.Id, e.youth.Id)

	if got := assignees(e, e.admin, e.youth); slices.Contains(got, user.Id) || !slices.Contains(got, e.zoeID) {
		t.Errorf("assignees: %v", got)
	}
	in := taskInput(e.youth.Id, "Ausflug")
	in.ResponsibleId = &user.Id
	e.admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)

	_, task := officeTask(e, &user.Id, nil)
	if got := task.Task.Responsible; got == nil || got.HasAccess {
		t.Errorf("holder without the right to read: %+v", got)
	}
	if own := myTasks(bare, ""); len(own) != 0 {
		t.Errorf("own tasks without the right to read: %+v", own)
	}
}

func TestReadersMayChooseAssignees(t *testing.T) {
	e := newTaskEnv(t)
	reader, user := memberWith(e.admin, "tasks.read")
	giveAreas(e.admin, user.Id, e.youth.Id)
	assignees(e, reader, e.youth)
	reader.expectError(http.StatusForbidden, "forbidden", "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.seniors.Id), nil)
}

func TestIdeas(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Sommerfest")
	in.Status = ptr(api.NewTaskStatus("idea"))
	task := createTask(e.zoe, in)
	if task.Task.Status != "idea" {
		t.Fatalf("status %q, want idea", task.Task.Status)
	}
	for _, status := range []api.TaskStatus{"open", "idea"} {
		task = changeTask(e.zoe, "PUT", task, "/status", api.UpdateTaskStatusRequest{Version: task.Task.Version, Status: status})
		if task.Task.Status != status {
			t.Errorf("status %q, want %q", task.Task.Status, status)
		}
	}
	if got := createTask(e.zoe, taskInput(e.youth.Id, "Halle buchen")).Task.Status; got != "open" {
		t.Errorf("status without one: %q", got)
	}
	in.Status = ptr(api.NewTaskStatus("done"))
	e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)

	finished := createTask(e.zoe, taskInput(e.youth.Id, "Plakat"))
	changeTask(e.zoe, "PUT", finished, "/status", api.UpdateTaskStatusRequest{Version: finished.Task.Version, Status: "done"})
	for query, want := range map[string]int{
		"": 2,
		"?closedSince=" + time.Now().AddDate(0, 0, -1).Format(time.DateOnly): 3,
		"?closedSince=" + time.Now().AddDate(0, 0, 2).Format(time.DateOnly):  2,
	} {
		if got := taskTitles(e.zoe, query); len(got) != want {
			t.Errorf("tasks%s: %v, want %d", query, got, want)
		}
	}
}
