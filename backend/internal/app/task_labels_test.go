package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
)

type labelEnv struct {
	taskEnv
	board *client
}

// newLabelEnv adds a member of the board, who may manage labels and, through tasks.manage, sees every task.
func newLabelEnv(t *testing.T) labelEnv {
	t.Helper()
	e := newTaskEnv(t)
	board, user := signIn(e.admin, "berta", notAdmin)
	giveDepartments(e.admin, user.Id, "board")
	return labelEnv{taskEnv: e, board: board}
}

func createLabel(c *client, name string) api.TaskLabel {
	c.env.t.Helper()
	var out api.TaskLabel
	c.mustDo(http.StatusCreated, "POST", "/t/task-labels", api.TaskLabelInput{Name: name}, &out)
	return out
}

func labelPath(l api.TaskLabel, rest string) string {
	return "/t/task-labels/" + l.Id.String() + rest
}

func listLabels(c *client) []api.TaskLabel {
	c.env.t.Helper()
	var out []api.TaskLabel
	c.mustDo(http.StatusOK, "GET", "/t/task-labels", nil, &out)
	return out
}

func labelNames(refs []api.TaskLabelRef) []string {
	out := []string{}
	for _, l := range refs {
		out = append(out, l.Name)
	}
	return out
}

func labelled(e labelEnv, areaID int64, title string, labels ...api.TaskLabel) api.TaskDetail {
	e.t.Helper()
	in := taskInput(areaID, title)
	ids := []uuid.UUID{}
	for _, l := range labels {
		ids = append(ids, l.Id)
	}
	in.LabelIds = &ids
	in.ResponsibleId = &e.zoeID
	return createTask(e.zoe, in)
}

func expectTask(t *testing.T, c *client, d api.TaskDetail, version int64, labels ...string) {
	t.Helper()
	got := getTask(c, d).Task
	if got.Version != version || !slices.Equal(labelNames(got.Labels), labels) {
		t.Errorf("%s has version %d and labels %v, want %d and %v", got.Title, got.Version, labelNames(got.Labels), version, labels)
	}
}

func TestLabelsAreManagedByFew(t *testing.T) {
	e := newLabelEnv(t)
	label := createLabel(e.board, " Turnier ")
	if label.Name != "Turnier" || label.Version != 1 || label.Tasks == nil || *label.Tasks != 0 {
		t.Fatalf("created %+v", label)
	}
	var renamed api.TaskLabel
	e.board.mustDo(http.StatusOK, "PUT", labelPath(label, ""), api.UpdateTaskLabelRequest{Version: label.Version, Name: "TURNIER"}, &renamed)
	if renamed.Name != "TURNIER" || renamed.Version != 2 {
		t.Errorf("renamed %+v", renamed)
	}

	for _, r := range []taskRequest{
		{"POST", "/t/task-labels", api.TaskLabelInput{Name: "Neu"}},
		{"PUT", labelPath(label, ""), api.UpdateTaskLabelRequest{Version: 2, Name: "Neu"}},
		{"POST", labelPath(label, "/merge"), api.MergeTaskLabelRequest{Version: 2, IntoId: label.Id}},
		{"DELETE", labelPath(label, ""), nil},
	} {
		e.zoe.expectError(http.StatusForbidden, "forbidden", r.method, r.path, r.body)
	}
	if got := listLabels(e.zoe); len(got) != 1 || got[0].Name != "TURNIER" || got[0].Tasks != nil {
		t.Errorf("list as youth: %+v", got)
	}

	other := createLabel(e.board, "Halle")
	e.board.expectError(http.StatusConflict, "conflict", "POST", "/t/task-labels", api.TaskLabelInput{Name: "turnier"})
	e.board.expectError(http.StatusConflict, "conflict", "PUT", labelPath(other, ""), api.UpdateTaskLabelRequest{Version: 1, Name: "turnier"})
	e.board.expectError(http.StatusBadRequest, "invalid", "POST", "/t/task-labels", api.TaskLabelInput{Name: "  "})
	e.board.expectError(http.StatusBadRequest, "invalid", "PUT", labelPath(other, ""), api.UpdateTaskLabelRequest{Version: 1, Name: "  "})
	e.board.expectError(http.StatusConflict, "outdated", "PUT", labelPath(label, ""), api.UpdateTaskLabelRequest{Version: 1, Name: "Neu"})
	missing := api.TaskLabel{Id: uuid.New()}
	e.board.expectError(http.StatusNotFound, "not_found", "PUT", labelPath(missing, ""), api.UpdateTaskLabelRequest{Version: 1, Name: "Neu"})
	e.board.expectError(http.StatusNotFound, "not_found", "DELETE", labelPath(missing, ""), nil)

	if got := listLabels(e.board); len(got) != 2 || got[0].Name != "Halle" {
		t.Errorf("labels by name: %+v", got)
	}
	task := labelled(e, e.youth.Id, "Halle buchen", label)
	only, _ := memberWith(e.admin, "tasks.labels")
	listLabels(only)
	only.expectError(http.StatusForbidden, "forbidden", "GET", "/t/tasks", nil)
	only.expectError(http.StatusForbidden, "forbidden", "GET", taskPath(task, ""), nil)
}

func TestLabelsOfTasks(t *testing.T) {
	e := newLabelEnv(t)
	turnier, halle := createLabel(e.board, "Turnier"), createLabel(e.board, "Halle")
	task := labelled(e, e.youth.Id, "Halle buchen", turnier, halle, turnier)
	expectTask(t, e.zoe, task, 1, "Halle", "Turnier")

	update := updateOfTask(task)
	update.Title = "Sporthalle buchen"
	task = changeTask(e.zoe, "PUT", task, "", update)
	expectTask(t, e.zoe, task, 2, "Halle", "Turnier")

	update = updateOfTask(task)
	update.LabelIds = &[]uuid.UUID{halle.Id, turnier.Id, halle.Id}
	task = changeTask(e.zoe, "PUT", task, "", update)
	if task.Task.Version != 2 {
		t.Errorf("same labels raised the version to %d", task.Task.Version)
	}

	update.LabelIds = &[]uuid.UUID{turnier.Id}
	task = changeTask(e.zoe, "PUT", task, "", update)
	expectTask(t, e.zoe, task, 3, "Turnier")
	fields := e.strings(`SELECT details->>'changedFields' FROM audit_log WHERE action = 'task.updated' ORDER BY id DESC LIMIT 1`)
	if !slices.Equal(fields, []string{`["labelIds"]`}) {
		t.Errorf("changedFields = %v", fields)
	}
	if n := e.strings(`SELECT 'x' FROM audit_log WHERE (summary || details::text) ~* 'turnier|halle'`); len(n) != 0 {
		t.Errorf("%d entries name a label or a title", len(n))
	}

	stale := updateOfTask(task)
	stale.Version, stale.LabelIds = 1, &[]uuid.UUID{halle.Id}
	e.zoe.expectError(http.StatusConflict, "outdated", "PUT", taskPath(task, ""), stale)

	var list []api.Task
	e.zoe.mustDo(http.StatusOK, "GET", "/t/tasks", nil, &list)
	if len(list) != 1 || !slices.Equal(labelNames(list[0].Labels), []string{"Turnier"}) {
		t.Errorf("list: %+v", list)
	}
	if own := myTasks(e.zoe, ""); len(own) != 1 || !slices.Equal(labelNames(own[0].Task.Labels), []string{"Turnier"}) {
		t.Errorf("own tasks: %+v", own)
	}

	update = updateOfTask(task)
	update.LabelIds = &[]uuid.UUID{}
	task = changeTask(e.zoe, "PUT", task, "", update)
	expectTask(t, e.zoe, task, 4)

	second := addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	foreign := uuid.New()
	e.exec("INSERT INTO tasks.labels (id, tenant_id, name) VALUES ('" + foreign.String() + "', '" + second.String() + "', 'Fremd')")
	for _, id := range []uuid.UUID{uuid.New(), foreign} {
		update = updateOfTask(task)
		update.LabelIds = &[]uuid.UUID{id}
		e.zoe.expectError(http.StatusBadRequest, "invalid", "PUT", taskPath(task, ""), update)
		in := taskInput(e.youth.Id, "Neu")
		in.LabelIds = &[]uuid.UUID{id}
		e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", in)
	}
	if _, err := e.owner.Exec(t.Context(), `INSERT INTO tasks.task_labels (tenant_id, task_id, label_id) VALUES ($1, $2, $3)`, e.tenant, task.Task.Id, foreign); err == nil {
		t.Error("a task got a label of another tenant")
	}

	update = updateOfTask(task)
	update.LabelIds = &[]uuid.UUID{halle.Id}
	e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(task, ""), update)
}

func TestMergingLabels(t *testing.T) {
	e := newLabelEnv(t)
	old, kept := createLabel(e.board, "Alt"), createLabel(e.board, "Neu")
	a := labelled(e, e.youth.Id, "A", old)
	b := labelled(e, e.seniors.Id, "B", old, kept)
	c := labelled(e, e.youth.Id, "C")
	hidden := labellerWithoutAreas(t, e)

	e.board.expectError(http.StatusBadRequest, "invalid", "POST", labelPath(old, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: old.Id})
	e.board.expectError(http.StatusBadRequest, "invalid", "POST", labelPath(old, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: uuid.New()})
	e.board.expectError(http.StatusConflict, "outdated", "POST", labelPath(old, "/merge"), api.MergeTaskLabelRequest{Version: 2, IntoId: kept.Id})

	var merged api.TaskLabel
	hidden.mustDo(http.StatusOK, "POST", labelPath(old, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: kept.Id}, &merged)
	if merged.Id != kept.Id || merged.Tasks == nil || *merged.Tasks != 2 {
		t.Errorf("merged into %+v", merged)
	}
	expectTask(t, e.zoe, a, 2, "Neu")
	expectTask(t, e.zoe, b, 2, "Neu")
	expectTask(t, e.zoe, c, 1)
	if got := listLabels(e.board); len(got) != 1 || got[0].Id != kept.Id {
		t.Errorf("labels: %+v", got)
	}
	details := e.strings(`SELECT details->>'tasks' FROM audit_log WHERE action = 'task_label.merged' AND entity_ref = $1`, old.Id.String())
	if !slices.Equal(details, []string{"2"}) {
		t.Errorf("merge entries: %v", details)
	}
	e.board.expectError(http.StatusNotFound, "not_found", "POST", labelPath(old, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: kept.Id})
}

func TestDeletingLabels(t *testing.T) {
	e := newLabelEnv(t)
	gone, kept := createLabel(e.board, "Alt"), createLabel(e.board, "Neu")
	a, b := labelled(e, e.youth.Id, "A", gone, kept), labelled(e, e.seniors.Id, "B", kept)
	c := labelled(e, e.seniors.Id, "C", gone)
	hidden := labellerWithoutAreas(t, e)

	hidden.mustDo(http.StatusNoContent, "DELETE", labelPath(gone, ""), nil, nil)
	expectTask(t, e.zoe, a, 2, "Neu")
	expectTask(t, e.zoe, b, 1, "Neu")
	expectTask(t, e.zoe, c, 2)
	if got := listLabels(e.board); len(got) != 1 || *got[0].Tasks != 2 {
		t.Errorf("labels: %+v", got)
	}
	if n := auditCount(e.env, "task_label.deleted"); n != 1 {
		t.Errorf("%d deletions recorded", n)
	}
}

func TestLabelsOfOtherTenantsStayUntouched(t *testing.T) {
	e := newLabelEnv(t)
	own := createLabel(e.board, "Eigen")
	second := addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	foreign := api.TaskLabel{Id: uuid.New()}
	e.exec("INSERT INTO tasks.labels (id, tenant_id, name) VALUES ('" + foreign.Id.String() + "', '" + second.String() + "', 'Fremd')")

	e.board.expectError(http.StatusNotFound, "not_found", "PUT", labelPath(foreign, ""), api.UpdateTaskLabelRequest{Version: 1, Name: "Neu"})
	e.board.expectError(http.StatusNotFound, "not_found", "POST", labelPath(foreign, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: own.Id})
	e.board.expectError(http.StatusBadRequest, "invalid", "POST", labelPath(own, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: foreign.Id})
	e.board.expectError(http.StatusNotFound, "not_found", "DELETE", labelPath(foreign, ""), nil)

	left := e.strings(`SELECT name || ' ' || version FROM tasks.labels ORDER BY name`)
	if !slices.Equal(left, []string{"Eigen 1", "Fremd 1"}) {
		t.Errorf("labels: %v", left)
	}
}

// The other request is played by a transaction, so that it is sure to commit while the deletion waits for the task.
func TestLabelRemovedWhileItIsDeleted(t *testing.T) {
	e := newLabelEnv(t)
	label := createLabel(e.board, "Alt")
	task := labelled(e, e.youth.Id, "A", label)
	labelled(e, e.youth.Id, "B", label)

	ctx := t.Context()
	tx, err := e.owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	for _, sql := range []string{
		"UPDATE tasks.tasks SET version = version + 1 WHERE id = $1",
		"DELETE FROM tasks.task_labels WHERE task_id = $1",
	} {
		if _, err := tx.Exec(ctx, sql, task.Task.Id); err != nil {
			t.Fatal(err)
		}
	}
	status := make(chan int, 1)
	go func() { status <- e.board.do("DELETE", labelPath(label, ""), nil, nil) }()
	waitForBlocked(t, e.env, 1)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if got := <-status; got != http.StatusNoContent {
		t.Fatalf("delete: %d", got)
	}
	expectTask(t, e.zoe, task, 2)
	counted := e.strings(`SELECT details->>'tasks' FROM audit_log WHERE action = 'task_label.deleted'`)
	if !slices.Equal(counted, []string{"1"}) {
		t.Errorf("deletion counted %v tasks, want 1", counted)
	}
}

// labellerWithoutAreas may read tasks and manage labels, but has no area and therefore sees no task.
func labellerWithoutAreas(t *testing.T, e labelEnv) *client {
	t.Helper()
	c, _ := memberWith(e.admin, "tasks.read", "tasks.labels")
	if got := taskTitles(c, ""); len(got) != 0 {
		t.Fatalf("a member without areas sees %v", got)
	}
	return c
}

// behindLock holds the rows of lockSQL until every request waits, so that they are under way at the same time.
func behindLock(e labelEnv, lockSQL string, requests ...func() int) []int {
	e.t.Helper()
	ctx := context.Background()
	tx, err := e.owner.Begin(ctx)
	if err != nil {
		e.t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, lockSQL); err != nil {
		e.t.Fatal(err)
	}
	results := make(chan int, len(requests))
	for _, request := range requests {
		go func() { results <- request() }()
		waitForBlocked(e.t, e.env, 1)
	}
	waitForBlocked(e.t, e.env, len(requests))
	if err := tx.Commit(ctx); err != nil {
		e.t.Fatal(err)
	}
	statuses := []int{}
	for range requests {
		statuses = append(statuses, <-results)
	}
	slices.Sort(statuses)
	return statuses
}

func TestParallelLabelChangesDoNotDeadlock(t *testing.T) {
	e := newLabelEnv(t)
	a, b := createLabel(e.board, "A"), createLabel(e.board, "B")
	task := labelled(e, e.youth.Id, "Turnier", a, b)
	merge := func(from, into api.TaskLabel) func() int {
		return func() int {
			return e.board.do("POST", labelPath(from, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: into.Id}, nil)
		}
	}
	got := behindLock(e, "SELECT 1 FROM tasks.labels FOR UPDATE", merge(a, b), merge(b, a))
	if !slices.Equal(got, []int{http.StatusOK, http.StatusBadRequest}) {
		t.Errorf("merging both ways: %v", got)
	}

	rest := listLabels(e.board)[0]
	task = getTask(e.zoe, task)
	update := updateOfTask(task)
	update.Title, update.LabelIds = "Pokalturnier", &[]uuid.UUID{rest.Id}
	got = behindLock(e, "SELECT 1 FROM tasks.tasks FOR UPDATE",
		func() int { return e.zoe.do("PUT", taskPath(task, ""), update, nil) },
		func() int { return e.board.do("DELETE", labelPath(rest, ""), nil, nil) })
	if !slices.Equal(got, []int{http.StatusOK, http.StatusNoContent}) {
		t.Errorf("setting a label while it is deleted: %v", got)
	}
	expectTask(t, e.zoe, task, task.Task.Version+2)
}

func TestMigrationGivesTheBoardLabels(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 38); err != nil {
		t.Fatal(err)
	}
	versions := func() []string {
		return e.strings(`SELECT key || ' ' || version FROM departments WHERE tenant_id = $1 ORDER BY key`, e.tenant)
	}
	before := versions()
	if err := database.Migrate(url); err != nil {
		t.Fatal(err)
	}
	got := e.strings(`SELECT department_key FROM department_permissions WHERE permission = 'tasks.labels'`)
	if !slices.Equal(got, []string{"board"}) {
		t.Errorf("departments with tasks.labels: %v", got)
	}
	want := slices.Clone(before)
	want[slices.Index(want, "board 1")] = "board 2"
	if after := versions(); !slices.Equal(after, want) {
		t.Errorf("versions %v, want %v", after, want)
	}
}
