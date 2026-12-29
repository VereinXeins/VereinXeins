package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func deactivateArea(admin *client, a api.Area) {
	admin.env.t.Helper()
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/areas/%d", a.Id), api.UpdateAreaRequest{Version: a.Version, Name: a.Name, Active: false}, nil)
}

func assignees(e taskEnv, c *client, a api.Area) []int64 {
	e.t.Helper()
	var people []api.TaskPerson
	c.mustDo(http.StatusOK, "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", a.Id), nil, &people)
	ids := make([]int64, 0, len(people))
	for _, p := range people {
		ids = append(ids, p.Id)
	}
	return ids
}

func TestTasksNeedTheRightToRead(t *testing.T) {
	e := newTaskEnv(t)
	in := taskInput(e.youth.Id, "Halle buchen")
	in.ResponsibleId = &e.zoeID
	task := createTask(e.zoe, in)

	bare, user := memberWith(e.admin)
	giveAreas(e.admin, user.Id, e.youth.Id)
	bare.expectMissing("Aufgaben lesen", "GET", "/t/tasks", nil)
	bare.expectMissing("Aufgaben lesen", "GET", taskPath(task, ""), nil)
	bare.expectMissing("Aufgaben lesen", "POST", taskPath(task, "/comments"), api.AddTaskCommentRequest{Text: "Hallo"})

	onlyDepartments(e.admin, e.zoeID)
	if got := myTasks(e.zoe, ""); len(got) != 0 {
		t.Fatalf("own tasks without the permission to read: %d", len(got))
	}

	reader, user := memberWith(e.admin, "tasks.read")
	giveAreas(e.admin, user.Id, e.youth.Id)
	if got := taskTitles(reader, ""); !slices.Equal(got, []string{"Halle buchen"}) {
		t.Fatalf("a reader sees %v", got)
	}
	comment(reader, getTask(reader, task), "Hallo")
}

func TestTasksNeedTheRightToCreate(t *testing.T) {
	e := newTaskEnv(t)
	reader, user := memberWith(e.admin, "tasks.read")
	giveAreas(e.admin, user.Id, e.youth.Id)
	reader.expectMissing("Aufgaben anlegen", "POST", "/t/tasks", taskInput(e.youth.Id, "Neu"))
	reader.expectMissing("Aufgaben anlegen", "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.youth.Id), nil)

	author, user := memberWith(e.admin, "tasks.read", "tasks.create")
	giveAreas(e.admin, user.Id, e.youth.Id)
	createTask(author, taskInput(e.youth.Id, "Neu"))
	author.expectError(http.StatusForbidden, "forbidden", "POST", "/t/tasks", taskInput(e.seniors.Id, "Fremd"))
}

func TestManagingTasksCoversAllAreas(t *testing.T) {
	e := newTaskEnv(t)
	inSeniors := createTask(e.zoe, taskInput(e.seniors.Id, "Ausflug"))
	inYouth := createTask(e.zoe, taskInput(e.youth.Id, "Turnier"))
	deactivateArea(e.admin, e.youth)

	manager, _ := memberWith(e.admin, "tasks.manage")
	if got := taskTitles(manager, ""); len(got) != 2 {
		t.Fatalf("who manages all tasks sees %v", got)
	}
	for _, task := range []api.TaskDetail{inSeniors, inYouth} {
		seen := getTask(manager, task)
		if !seen.Task.CanEdit {
			t.Errorf("%q cannot be edited", seen.Task.Title)
		}
		manager.mustDo(http.StatusOK, "PUT", taskPath(task, "/status"), api.UpdateTaskStatusRequest{Version: seen.Task.Version, Status: "discarded"}, nil)
	}
	createTask(manager, taskInput(e.seniors.Id, "Neu im fremden Bereich"))
	manager.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", taskInput(e.youth.Id, "Neu im ruhenden Bereich"))
}

func TestAdminsWithoutTheRightSeeOnlyTheirAreas(t *testing.T) {
	e := newTaskEnv(t)
	createTask(e.zoe, taskInput(e.seniors.Id, "Ausflug"))
	mine := createTask(e.zoe, taskInput(e.youth.Id, "Turnier"))
	onlyDepartments(e.admin, adminID(e.admin), "youth")
	giveAreas(e.admin, adminID(e.admin), e.youth.Id)

	if got := taskTitles(e.admin, ""); !slices.Equal(got, []string{"Turnier"}) {
		t.Fatalf("an admin without the permission sees %v", got)
	}
	if getTask(e.admin, mine).Task.CanEdit {
		t.Error("being admin alone makes a task of others editable")
	}
	e.admin.expectError(http.StatusForbidden, "forbidden", "POST", "/t/tasks", taskInput(e.seniors.Id, "Fremd"))
}

func TestPeopleWhoManageTasksCanBeResponsibleAnywhere(t *testing.T) {
	e := newTaskEnv(t)
	_, manager := memberWith(e.admin, "tasks.manage")
	second, _ := signIn(e.admin, "carl", api.Admin)
	onlyDepartments(e.admin, adminID(second))

	got := assignees(e, e.zoe, e.seniors)
	if !slices.Contains(got, manager.Id) || !slices.Contains(got, e.zoeID) {
		t.Fatalf("assignees of an area: %v", got)
	}
	if slices.Contains(got, adminID(second)) {
		t.Fatal("an admin without area and permission is offered as responsible")
	}
	in := taskInput(e.seniors.Id, "Ausflug")
	in.ResponsibleId = &manager.Id
	if task := createTask(e.zoe, in); !task.Task.Responsible.HasAccess {
		t.Fatal("who manages all tasks is shown without access")
	}
}

func TestSwitchedOffTasksStayNotFound(t *testing.T) {
	e := newTaskEnv(t)
	bare, _ := memberWith(e.admin)
	switchTasks(e.admin, false)
	bare.expectError(http.StatusNotFound, "not_found", "GET", "/t/tasks", nil)
	bare.expectError(http.StatusNotFound, "not_found", "POST", "/t/tasks", taskInput(e.youth.Id, "Neu"))
}

func TestSurveysNeedTheRightInTheirDepartment(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	createMemberWithEmail(admin, "Mia", "mia@example.org", "passive")
	allowed := createDepartment(admin, "Festausschuss")
	silent := createDepartment(admin, "Beirat")
	setPermissions(e, silent.Key, "members.read")
	sven := signInWith(admin, "sven", allowed.Key, silent.Key)

	refusal := "Umfragen kannst du nur für ein Ressort anlegen, das Umfragen anlegen darf."
	expect := func(method, path string, body any) {
		t.Helper()
		var got api.Error
		if status := sven.do(method, path, body, &got); status != http.StatusForbidden || got.Message != refusal {
			t.Fatalf("%s %s: %d %q", method, path, status, got.Message)
		}
	}
	expect("POST", "/t/surveys", surveyInput("Für den Beirat", silent.Key))

	draft := createSurvey(sven, surveyInput("Sommerfest", allowed.Key))
	expect("PUT", surveyPath(draft, ""), updateOfSurvey(draft.Version, surveyInput("Sommerfest", silent.Key)))

	setPermissions(e, allowed.Key, "members.read")
	expect("POST", surveyPath(draft, "/start"), startIn(t, draft.Version, 14))
	setPermissions(e, allowed.Key, "members.read", "surveys.create")
	sven.mustDo(http.StatusOK, "POST", surveyPath(draft, "/start"), startIn(t, draft.Version, 14), nil)
}

func TestSurveysStillBelongToTheirOwner(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	sven := signInWith(admin, "sven", "youth")
	olga := signInWith(admin, "olga", "youth")
	survey := createSurvey(sven, surveyInput("Zeltlager", "youth"))

	olga.expectError(http.StatusNotFound, "not_found", "GET", surveyPath(survey, ""), nil)
	if got := listSurveys(olga); len(got) != 0 {
		t.Fatalf("the permission to create shows surveys of others: %+v", got)
	}
}
