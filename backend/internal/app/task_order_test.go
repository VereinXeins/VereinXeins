package app_test

import (
	"bytes"
	"fmt"
	"log/slog"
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
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
)

func columnTitles(c *client, status api.TaskStatus) []string {
	c.env.t.Helper()
	var list []api.Task
	c.mustDo(http.StatusOK, "GET", "/t/tasks?order=position", nil, &list)
	out := []string{}
	for _, task := range list {
		if task.Status == status {
			out = append(out, task.Title)
		}
	}
	return out
}

func expectColumn(t *testing.T, c *client, status api.TaskStatus, want ...string) {
	t.Helper()
	if got := columnTitles(c, status); !slices.Equal(got, want) {
		t.Errorf("column %s is %v, want %v", status, got, want)
	}
}

func placement(d api.TaskDetail, status api.TaskStatus, after ...uuid.UUID) api.UpdateTaskStatusRequest {
	out := api.UpdateTaskStatusRequest{Version: d.Task.Version, Status: status, Place: &api.TaskPlace{}}
	if len(after) > 0 {
		out.Place.After = &after[0]
	}
	return out
}

func place(c *client, d api.TaskDetail, status api.TaskStatus, after ...uuid.UUID) api.TaskDetail {
	c.env.t.Helper()
	return changeTask(c, "PUT", d, "/status", placement(d, status, after...))
}

// cards creates open tasks of zoe in the youth area, in this order.
func cards(e taskEnv, titles ...string) []api.TaskDetail {
	e.t.Helper()
	out := []api.TaskDetail{}
	for _, title := range titles {
		in := taskInput(e.youth.Id, title)
		in.ResponsibleId = &e.zoeID
		out = append(out, createTask(e.zoe, in))
	}
	return out
}

func reorders(e *env) int {
	return len(e.strings(`SELECT 'x' FROM audit_log WHERE action = 'task.reordered'`))
}

func TestNewCardsComeLast(t *testing.T) {
	e := newTaskEnv(t)
	for _, c := range []struct{ title, due string }{{"A", "2027-03-01"}, {"B", "2027-02-01"}, {"C", "2027-01-05"}} {
		in := taskInput(e.youth.Id, c.title)
		in.DueDate = day(c.due)
		createTask(e.zoe, in)
	}
	expectColumn(t, e.zoe, "open", "A", "B", "C")
	for _, query := range []string{"", "?order=due"} {
		if got := taskTitles(e.zoe, query); !slices.Equal(got, []string{"C", "B", "A"}) {
			t.Errorf("by due date%s: %v", query, got)
		}
	}
	e.zoe.expectError(http.StatusBadRequest, "invalid", "GET", "/t/tasks?order=title", nil)
}

func TestCardsArePlaced(t *testing.T) {
	e := newTaskEnv(t)
	c := cards(e, "A", "B", "C", "D")
	a, b, cc, d := c[0], c[1], c[2], c[3]

	d = place(e.zoe, d, "open")
	expectColumn(t, e.zoe, "open", "D", "A", "B", "C")
	d = place(e.zoe, d, "open", b.Task.Id)
	expectColumn(t, e.zoe, "open", "A", "B", "D", "C")
	d = place(e.zoe, d, "open", cc.Task.Id)
	expectColumn(t, e.zoe, "open", "A", "B", "C", "D")
	cards(e, "E")
	expectColumn(t, e.zoe, "open", "A", "B", "C", "D", "E")

	a = place(e.zoe, a, "idea")
	b = place(e.zoe, b, "idea", a.Task.Id)
	cc = place(e.zoe, cc, "idea", a.Task.Id)
	expectColumn(t, e.zoe, "idea", "A", "C", "B")
	// Without a place a new status puts the card on top, the same status leaves it where it is.
	d = changeTask(e.zoe, "PUT", d, "/status", api.UpdateTaskStatusRequest{Version: d.Task.Version, Status: "idea"})
	expectColumn(t, e.zoe, "idea", "D", "A", "C", "B")
	wait := api.UpdateTaskStatusRequest{Version: cc.Task.Version, Status: "waiting", WaitingFor: ptr("Gemeinde")}
	cc = changeTask(e.zoe, "PUT", cc, "/status", wait)
	blocked := placement(b, "waiting", cc.Task.Id)
	blocked.WaitingFor = ptr("Halle")
	changeTask(e.zoe, "PUT", b, "/status", blocked)
	expectColumn(t, e.zoe, "waiting", "C", "B")
}

func TestWaitingCardsAreReordered(t *testing.T) {
	e := newTaskEnv(t)
	c := cards(e, "A", "B")
	wait := func(d api.TaskDetail, who string, version int64) api.UpdateTaskStatusRequest {
		out := placement(d, "waiting")
		out.WaitingFor, out.Version = &who, version
		return out
	}
	a := changeTask(e.zoe, "PUT", c[0], "/status", wait(c[0], "Gemeinde", c[0].Task.Version))
	b := changeTask(e.zoe, "PUT", c[1], "/status", wait(c[1], "Halle", c[1].Task.Version))
	expectColumn(t, e.zoe, "waiting", "B", "A")

	got := changeTask(e.zoe, "PUT", a, "/status", wait(a, " Gemeinde ", a.Task.Version+7))
	if got.Task.Version != a.Task.Version || reorders(e.env) != 1 {
		t.Errorf("reorder: version %d, %d entries", got.Task.Version, reorders(e.env))
	}
	expectColumn(t, e.zoe, "waiting", "A", "B")
	e.zoe.expectError(http.StatusConflict, "outdated", "PUT", taskPath(b, "/status"), wait(b, "Verband", b.Task.Version+7))
	expectColumn(t, e.zoe, "waiting", "A", "B")
	// A change of the text with a place is one change with one entry.
	b = changeTask(e.zoe, "PUT", b, "/status", wait(b, "Verband", b.Task.Version))
	expectColumn(t, e.zoe, "waiting", "B", "A")
	if reorders(e.env) != 1 {
		t.Errorf("%d reorder entries", reorders(e.env))
	}
}

func TestReorderingIgnoresTheVersion(t *testing.T) {
	e := newTaskEnv(t)
	c := cards(e, "A", "B", "C")
	stale := placement(c[2], "open")
	stale.Version = 99
	got := changeTask(e.zoe, "PUT", c[2], "/status", stale)
	if got.Task.Version != c[2].Task.Version || reorders(e.env) != 1 {
		t.Errorf("reorder: version %d, %d entries", got.Task.Version, reorders(e.env))
	}
	expectColumn(t, e.zoe, "open", "C", "A", "B")

	// Where the card already is, nothing happens.
	for _, r := range []struct {
		card  api.TaskDetail
		after []uuid.UUID
	}{
		{card: c[2]},
		{c[0], []uuid.UUID{c[2].Task.Id}},
		{c[0], []uuid.UUID{c[0].Task.Id}},
		{c[1], []uuid.UUID{c[0].Task.Id}},
		{c[1], []uuid.UUID{uuid.New()}},
	} {
		changeTask(e.zoe, "PUT", r.card, "/status", placement(r.card, "open", r.after...))
	}
	if reorders(e.env) != 1 {
		t.Errorf("%d reorder entries", reorders(e.env))
	}
	expectColumn(t, e.zoe, "open", "C", "A", "B")

	moved := placement(c[0], "done")
	moved.Version = 99
	e.zoe.expectError(http.StatusConflict, "outdated", "PUT", taskPath(c[0], "/status"), moved)
	expectColumn(t, e.zoe, "open", "C", "A", "B")
	if n := e.strings(`SELECT 'x' FROM audit_log WHERE action = 'task.reordered' AND details IS NOT NULL AND details::text NOT IN ('{}', 'null')`); len(n) != 0 {
		t.Error("a reorder entry carries details")
	}
}

func TestTwoHundredCardsIntoTheSameGap(t *testing.T) {
	e := newTaskEnv(t)
	c := cards(e, "A", "B", "C", "D")
	for i := range 200 {
		place(e.zoe, c[2+i%2], "open", c[0].Task.Id)
	}
	expectColumn(t, e.zoe, "open", "A", "D", "C", "B")
}

func TestTwoPlaceCardsAtOnce(t *testing.T) {
	e := newLabelEnv(t)
	c := cards(e.taskEnv, "A", "B", "C", "D")
	send := func(d api.TaskDetail) func() int {
		return func() int { return e.zoe.do("PUT", taskPath(d, "/status"), placement(d, "open", c[0].Task.Id), nil) }
	}
	got := behindLock(e, fmt.Sprintf(`SELECT pg_advisory_xact_lock(hashtextextended('%s', 727102))`, e.tenant), send(c[2]), send(c[3]))
	if !slices.Equal(got, []int{http.StatusOK, http.StatusOK}) {
		t.Errorf("answers %v", got)
	}
	if n := e.strings(`SELECT 'x' FROM tasks.tasks GROUP BY position HAVING count(*) > 1`); len(n) != 0 {
		t.Error("two cards share a position")
	}
	list := columnTitles(e.zoe, "open")
	if !slices.Equal(list, []string{"A", "C", "D", "B"}) && !slices.Equal(list, []string{"A", "D", "C", "B"}) {
		t.Errorf("column is %v", list)
	}
}

func TestAfterMustBeACardOfTheColumn(t *testing.T) {
	e := newTaskEnv(t)
	c := cards(e, "A", "B", "C")
	idea := place(e.zoe, cards(e, "Idee")[0], "idea")
	hidden := createTask(e.zoe, taskInput(e.seniors.Id, "Geheim"))
	second := addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	foreign := uuid.New()
	e.exec(fmt.Sprintf(`WITH a AS (INSERT INTO areas (tenant_id, name) VALUES ('%s', 'Fremd') RETURNING id)
		INSERT INTO tasks.tasks (id, tenant_id, area_id, title, description, priority, created_by, status)
		SELECT '%s', '%s', id, 'Fremd', '', 'normal', %d, 'open' FROM a`, second, foreign, second, adminID(e.admin)))

	// max sees only the youth area and has a card of their own there.
	in := taskInput(e.youth.Id, "Max")
	in.ResponsibleId = &e.maxID
	own := createTask(e.max, in)
	for _, after := range []uuid.UUID{idea.Task.Id, hidden.Task.Id, foreign, uuid.New()} {
		own = place(e.max, own, "open")
		expectColumn(t, e.max, "open", "Max", "A", "B", "C")
		own = place(e.max, own, "open", after)
		expectColumn(t, e.max, "open", "A", "B", "C", "Max")
	}
	// The card itself is not below itself in another column.
	own = place(e.max, own, "idea", own.Task.Id)
	expectColumn(t, e.max, "idea", "Idee", "Max")

	e.max.expectError(http.StatusForbidden, "forbidden", "PUT", taskPath(c[0], "/status"), placement(c[0], "open"))
	e.max.expectError(http.StatusNotFound, "not_found", "PUT", taskPath(hidden, "/status"), placement(hidden, "open"))
	e.zoe.expectError(http.StatusNotFound, "not_found", "PUT", "/t/tasks/"+foreign.String()+"/status", placement(c[0], "open"))
}

func TestCardsOfThePrivateSpaceArePlaced(t *testing.T) {
	e := newTaskEnv(t)
	e.tenant = openPrivateSpace(e.zoe)
	createTask(e.zoe, privateInput("A"))
	b := createTask(e.zoe, privateInput("B"))
	place(e.zoe, b, "open")
	expectColumn(t, e.zoe, "open", "B", "A")
	renameColumn(e.zoe, "open", "Heute", 0)
	expectColumns(t, listColumns(e.zoe), "idea", "open Heute 1", "in_progress", "waiting", "done")
	expectColumns(t, orderColumns(e.zoe, "open", "idea", "in_progress", "waiting", "done"),
		"open Heute 2", "idea 1", "in_progress 1", "waiting 1", "done 1")
}

func TestMigrationKeepsTheOrderOfTasks(t *testing.T) {
	e := newTaskEnv(t)
	var first api.TaskDetail
	for i, c := range []struct {
		title, due, priority, status string
	}{
		{"Ohne", "", "very_important", "open"},
		{"Spät", "2027-02-01", "normal", "open"},
		{"Normal", "2027-01-05", "normal", "open"},
		{"Dringend", "2027-01-05", "very_important", "open"},
		{"Auch normal", "2027-01-05", "normal", "open"},
		{"Idee", "", "normal", "idea"},
	} {
		in := taskInput(e.youth.Id, c.title)
		in.Priority, in.Status = api.TaskPriority(c.priority), ptr(api.NewTaskStatus(c.status))
		if c.due != "" {
			in.DueDate = day(c.due)
		}
		in.ResponsibleId = &e.zoeID
		if d := createTask(e.zoe, in); i == 0 {
			first = d
		}
	}
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 40); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(url); err != nil {
		t.Fatal(err)
	}
	got := e.strings(`SELECT status || ' ' || position || ' ' || title FROM tasks.tasks ORDER BY status DESC, position`)
	want := []string{"open 1 Dringend", "open 2 Normal", "open 3 Auch normal", "open 4 Spät", "open 5 Ohne", "idea 6 Idee"}
	if !slices.Equal(got, want) {
		t.Errorf("positions %v, want %v", got, want)
	}
	createTask(e.zoe, taskInput(e.youth.Id, "Neu"))
	expectColumn(t, e.zoe, "open", "Dringend", "Normal", "Auch normal", "Spät", "Ohne", "Neu")

	// The previous release changes only the status, so a card takes its number into the other column.
	e.exec(`UPDATE tasks.tasks SET status = 'open' WHERE title = 'Idee'`)
	var list []api.Task
	e.zoe.mustDo(http.StatusOK, "GET", "/t/tasks?order=position", nil, &list)
	place(e.zoe, first, "open", list[0].Id)
	expectColumn(t, e.zoe, "open", "Dringend", "Ohne", "Normal", "Auch normal", "Spät", "Idee", "Neu")
}

func listColumns(c *client) []api.TaskColumn {
	c.env.t.Helper()
	var out []api.TaskColumn
	c.mustDo(http.StatusOK, "GET", "/t/task-columns", nil, &out)
	return out
}

func renameColumn(c *client, status, name string, version int64) api.TaskColumn {
	c.env.t.Helper()
	var out api.TaskColumn
	c.mustDo(http.StatusOK, "PUT", "/t/task-columns/"+status, api.TaskColumnInput{Name: name, Version: version}, &out)
	return out
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// logInto serves the environment from a handler whose log is kept.
func logInto(e *env, log *syncBuffer) {
	e.t.Helper()
	logger := slog.New(slog.NewTextHandler(log, nil))
	queue, err := jobs.New(e.app, logger)
	if err != nil {
		e.t.Fatal(err)
	}
	handler, err := app.NewHTTPHandler(e.app, logger, queue, app.Options{SessionTTL: time.Hour})
	if err != nil {
		e.t.Fatal(err)
	}
	srv := httptest.NewServer(handler)
	e.t.Cleanup(srv.Close)
	e.url = srv.URL
}

func TestColumnNames(t *testing.T) {
	e := newLabelEnv(t)
	log := &syncBuffer{}
	logInto(e.env, log)
	expectColumns(t, listColumns(e.zoe), "idea", "open", "in_progress", "waiting", "done")
	got := renameColumn(e.board, "idea", " Sammelkorb ", 0)
	if got.Status != "idea" || deref(got.Name) != "Sammelkorb" || got.Version != 1 {
		t.Errorf("renamed %+v", got)
	}
	if again := renameColumn(e.board, "idea", "Sammelkorb", 0); again.Version != 1 {
		t.Errorf("the same name raised the version to %d", again.Version)
	}
	if got = renameColumn(e.board, "idea", "Ideenkiste", 1); got.Version != 2 {
		t.Errorf("renamed %+v", got)
	}
	renameColumn(e.board, "done", "Geschafft", 0)
	expectColumns(t, listColumns(e.zoe), "idea Ideenkiste 2", "open", "in_progress", "waiting", "done Geschafft 1")

	path := "/t/task-columns/idea"
	e.board.expectError(http.StatusConflict, "outdated", "PUT", path, api.TaskColumnInput{Name: "Neu", Version: 1})
	e.board.expectError(http.StatusConflict, "outdated", "PUT", path, api.TaskColumnInput{Name: "Neu", Version: 0})
	e.board.expectError(http.StatusConflict, "outdated", "PUT", "/t/task-columns/open", api.TaskColumnInput{Name: "Neu", Version: 1})
	for _, status := range []string{"discarded", "later"} {
		e.board.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/task-columns/"+status, api.TaskColumnInput{Name: "Neu"})
	}
	for _, name := range []string{"", "   ", strings.Repeat("x", 41)} {
		e.board.expectError(http.StatusBadRequest, "invalid", "PUT", path, api.TaskColumnInput{Name: name, Version: 2})
	}
	e.zoe.expectError(http.StatusForbidden, "forbidden", "PUT", path, api.TaskColumnInput{Name: "Neu", Version: 2})
	noRights, _ := memberWith(e.admin, "tasks.labels")
	noRights.expectError(http.StatusForbidden, "forbidden", "GET", "/t/task-columns", nil)

	first := e.tenant
	e.tenant = addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	switchTasks(e.admin, true)
	e.zoe.expectError(http.StatusForbidden, "forbidden", "GET", "/t/task-columns", nil)
	e.board.expectError(http.StatusForbidden, "forbidden", "PUT", path, api.TaskColumnInput{Name: "Neu"})
	expectColumns(t, listColumns(e.admin), "idea", "open", "in_progress", "waiting", "done")
	e.tenant = first

	entries := e.strings(`SELECT entity_ref FROM audit_log WHERE action = 'task_column.renamed' ORDER BY id`)
	if !slices.Equal(entries, []string{"idea", "idea", "done"}) {
		t.Errorf("entries: %v", entries)
	}
	if n := e.strings(`SELECT 'x' FROM audit_log WHERE (summary || COALESCE(details::text, '')) ~* 'sammelkorb|ideenkiste|geschafft'`); len(n) != 0 {
		t.Errorf("%d entries name a column", len(n))
	}
	if text := log.String(); !strings.Contains(text, "task-columns") || strings.Contains(text, "Sammelkorb") || strings.Contains(text, "Ideenkiste") {
		t.Errorf("request log: %s", text)
	}
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// expectColumns reads each want as status, name if there is one, and version if the column was changed.
func expectColumns(t *testing.T, got []api.TaskColumn, want ...string) {
	t.Helper()
	text := []string{}
	for _, c := range got {
		parts := []string{string(c.Status)}
		if c.Name != nil {
			parts = append(parts, *c.Name)
		}
		if c.Version != 0 {
			parts = append(parts, fmt.Sprint(c.Version))
		}
		text = append(text, strings.Join(parts, " "))
	}
	if !slices.Equal(text, want) {
		t.Errorf("columns %v, want %v", text, want)
	}
}

// columnOrder orders the columns based on what the client currently sees.
func columnOrder(c *client, statuses ...api.TaskColumnStatus) api.TaskColumnOrderInput {
	c.env.t.Helper()
	versions := map[api.TaskColumnStatus]int64{}
	for _, column := range listColumns(c) {
		versions[column.Status] = column.Version
	}
	var out api.TaskColumnOrderInput
	for _, status := range statuses {
		out.Columns = append(out.Columns, struct {
			Status  api.TaskColumnStatus  `json:"status"`
			Version api.TaskColumnVersion `json:"version"`
		}{status, versions[status]})
	}
	return out
}

func orderColumns(c *client, statuses ...api.TaskColumnStatus) []api.TaskColumn {
	c.env.t.Helper()
	var out []api.TaskColumn
	c.mustDo(http.StatusOK, "PUT", "/t/task-columns", columnOrder(c, statuses...), &out)
	return out
}

func columnReorders(e *env) []string {
	return e.strings(`SELECT summary || ' ' || details::text FROM audit_log WHERE action = 'task_columns.reordered'`)
}

func TestColumnsAreOrdered(t *testing.T) {
	e := newLabelEnv(t)
	standard := []api.TaskColumnStatus{"idea", "open", "in_progress", "waiting", "done"}
	moved := []api.TaskColumnStatus{"open", "in_progress", "idea", "waiting", "done"}
	if got := orderColumns(e.board, standard...); len(got) != 5 || len(columnReorders(e.env)) != 0 {
		t.Errorf("an unchanged order: %+v", got)
	}
	stale := columnOrder(e.board, moved...)
	renameColumn(e.board, "waiting", "Hängt", 0)
	e.board.expectError(http.StatusConflict, "outdated", "PUT", "/t/task-columns", stale)
	expectColumns(t, listColumns(e.zoe), "idea", "open", "in_progress", "waiting Hängt 1", "done")

	want := []string{"open 1", "in_progress 1", "idea 1", "waiting Hängt 2", "done 1"}
	expectColumns(t, orderColumns(e.board, moved...), want...)
	expectColumns(t, listColumns(e.zoe), want...)
	if got := renameColumn(e.board, "idea", "Sammelkorb", 1); got.Version != 2 {
		t.Errorf("renamed %+v", got)
	}
	expectColumns(t, listColumns(e.zoe), "open 1", "in_progress 1", "idea Sammelkorb 2", "waiting Hängt 2", "done 1")
	if got := columnReorders(e.env); !slices.Equal(got, []string{"Spalten umsortiert {}"}) {
		t.Errorf("entries: %v", got)
	}

	valid := columnOrder(e.board, standard...)
	for _, statuses := range [][]api.TaskColumnStatus{
		standard[:4], append(slices.Clone(standard), "idea"), {"idea", "idea", "in_progress", "waiting", "done"},
		{"idea", "open", "in_progress", "waiting", "discarded"}, {"idea", "open", "in_progress", "waiting", "later"},
	} {
		e.board.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/task-columns", columnOrder(e.board, statuses...))
	}
	e.zoe.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/task-columns", valid)
	first := e.tenant
	e.tenant = addTenant(e.env, "Zweitverein", adminID(e.admin), isAdmin)
	switchTasks(e.admin, true)
	e.board.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/task-columns", valid)
	e.tenant = openPrivateSpace(e.zoe)
	e.board.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/task-columns", valid)
	e.tenant = first
}

func TestTwoOrderColumnsAtOnce(t *testing.T) {
	e := newLabelEnv(t)
	orders := [2]api.TaskColumnOrderInput{
		columnOrder(e.board, "done", "idea", "open", "in_progress", "waiting"),
		columnOrder(e.board, "open", "idea", "in_progress", "waiting", "done"),
	}
	send := func(i int) func() int {
		return func() int { return e.board.do("PUT", "/t/task-columns", orders[i], nil) }
	}
	got := behindLock(e, fmt.Sprintf(`SELECT pg_advisory_xact_lock(hashtextextended('%s', 727102))`, e.tenant), send(0), send(1))
	slices.Sort(got)
	if !slices.Equal(got, []int{http.StatusOK, http.StatusConflict}) || len(columnReorders(e.env)) != 1 {
		t.Errorf("answers %v, %d entries", got, len(columnReorders(e.env)))
	}
	list := listColumns(e.board)
	won := []api.TaskColumnStatus{list[0].Status, list[1].Status}
	if !slices.Equal(won, []api.TaskColumnStatus{"done", "idea"}) && !slices.Equal(won, []api.TaskColumnStatus{"open", "idea"}) {
		t.Errorf("a mixture of both orders: %+v", list)
	}
}
