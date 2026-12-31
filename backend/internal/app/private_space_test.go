package app_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
)

func openPrivateSpace(c *client) uuid.UUID {
	c.env.t.Helper()
	var space api.PrivateSpace
	c.mustDo(http.StatusOK, "POST", "/api/private-space", nil, &space)
	return space.TenantId
}

func wholeMe(c *client) api.Me {
	c.env.t.Helper()
	var me api.Me
	c.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	return me
}

func privateInput(title string) api.TaskInput { return api.TaskInput{Title: title, Priority: "normal"} }

func signInAgain(e *env, username, password string) *client {
	e.t.Helper()
	c := e.client()
	c.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: username, Password: password}, nil)
	return c
}

func TestPrivateSpaceIsCreatedOnce(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	zoe, user := signIn(admin, "zoe", notAdmin)
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "POST", "/api/private-space", nil)
	if id := wholeMe(zoe).PrivateTenantId; id != nil {
		t.Fatalf("private space %s without asking for one", id)
	}

	// The lock on the account holds up the first request until another one runs into it.
	ctx := t.Context()
	tx, err := e.owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "SELECT 1 FROM users WHERE id = $1 FOR UPDATE", user.Id); err != nil {
		t.Fatal(err)
	}
	const requests = 10
	ids := make(chan string, requests)
	for range requests {
		go func() {
			var space api.PrivateSpace
			status := zoe.do("POST", "/api/private-space", nil, &space)
			ids <- fmt.Sprint(status, " ", space.TenantId)
		}()
	}
	waitForBlocked(t, e, 2)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	first := <-ids
	for range requests - 1 {
		if other := <-ids; other != first {
			t.Errorf("answers %q and %q", first, other)
		}
	}

	private := openPrivateSpace(zoe)
	if first != "200 "+private.String() {
		t.Errorf("answered %q, the private space is %s", first, private)
	}
	if id := wholeMe(zoe).PrivateTenantId; id == nil || *id != private {
		t.Errorf("me names the private space %v", id)
	}
	for what, sql := range map[string]string{
		"spaces":      "SELECT id::text FROM tenants WHERE owner_id IS NOT NULL",
		"memberships": "SELECT m.user_id::text FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE t.kind = 'private' AND NOT m.admin",
		"areas":       "SELECT a.name FROM areas a JOIN tenants t ON t.id = a.tenant_id WHERE t.kind = 'private'",
		"log entries": "SELECT a.action FROM audit_log a JOIN tenants t ON t.id = a.tenant_id WHERE t.kind = 'private'",
	} {
		if rows := e.strings(sql); len(rows) != 1 {
			t.Errorf("%s: %v, want one", what, rows)
		}
	}
	if n := auditCount(e, "private_space.created"); n != 1 {
		t.Errorf("creation was recorded %d times", n)
	}
	if other := openPrivateSpace(admin); other == private {
		t.Error("two accounts share a private space")
	}
}

func TestPrivateSpaceIsOnlyForItsOwner(t *testing.T) {
	e := newAccessEnv(t)
	everything := catalog(t).Keys()
	owner, ownerUser := memberWith(e.admin, everything...)
	member, memberUser := memberWith(e.admin, everything...)
	clubAdmin, _ := signIn(e.admin, "berta", isAdmin)
	mia := createMember(e.admin, "Mia")

	private, unknown := openPrivateSpace(owner), uuid.New()
	e.tenant = private
	task := addStep(owner, createTask(owner, privateInput("Zahnarzt")), "Anrufen")
	e.samples = sampleRequests(owner, api.Area{Id: task.Task.Area.Id}, task, mia)

	expectForeign := func(who string, c *client, d declaredAccess) {
		t.Helper()
		e.tenant = unknown
		wantStatus, want := e.send(c, d, ownerUser)
		e.tenant = private
		status, message := e.send(c, d, ownerUser)
		if status != http.StatusForbidden || status != wantStatus || message != want {
			t.Errorf("%s answers %d (%s) to %s, want %d (%s) like for an unknown tenant", d.operation, status, message, who, wantStatus, want)
		}
	}
	// A stray membership must not open the space either.
	addMember(e.env, private, memberUser.Id, notAdmin)
	for _, d := range declaredAccesses(t) {
		expectForeign("another member", member, d)
		expectForeign("an admin of the club", clubAdmin, d)
		expectForeign("an operator", e.admin, d)
		if !slices.Contains(d.tags, "tasks") {
			expectForeign("the owner", owner, d)
		} else if status, message := e.send(owner, d, ownerUser); status == http.StatusForbidden {
			t.Errorf("%s refuses the owner: %s", d.operation, message)
		}
	}
	if id := wholeMe(member).PrivateTenantId; id != nil {
		t.Errorf("the other member is shown the private space %s", id)
	}
}

func TestPrivateSpaceAppearsNowhere(t *testing.T) {
	e := newEnv(t)
	inSetup := setupRequest(adminPassword)
	inSetup.TenantKind = "private"
	e.client().expectError(http.StatusBadRequest, "invalid", "POST", "/api/setup", inSetup)
	operator := setupAdmin(t, e)
	switchTasks(operator, true)
	club := e.tenant
	area := createArea(operator, "Jugend")
	zoe, user := signIn(operator, "zoe", notAdmin)
	giveDepartments(operator, user.Id, "board")

	shown := func() map[string]string {
		t.Helper()
		out := map[string]string{}
		for name, c := range map[string]*client{"operator": operator, "zoe": zoe} {
			paths := []string{"/api/overview", "/api/my-tasks", "/api/my-process-steps", "/t/tasks?includeClosed=true", "/t/task-labels", "/t/audit",
				fmt.Sprintf("/t/task-assignees?areaId=%d", area.Id), fmt.Sprintf("/t/task-offices?areaId=%d", area.Id)}
			if c == operator {
				paths = append(paths, "/t/users", "/api/platform/tenants", "/api/platform/audit")
			}
			for _, path := range paths {
				var raw json.RawMessage
				c.mustDo(http.StatusOK, "GET", path, nil, &raw)
				out[name+" "+path] = string(raw)
			}
			out[name+" tenants"] = fmt.Sprintf("%+v", len(wholeMe(c).Tenants))
		}
		return out
	}
	before := shown()
	for _, c := range []*client{zoe, operator} {
		e.tenant = openPrivateSpace(c)
		addStep(c, createTask(c, privateInput("Zahnarzt")), "Anrufen")
		createLabel(c, "Familie")
	}
	private := e.tenant
	e.tenant = club
	for what, now := range shown() {
		if now != before[what] {
			t.Errorf("%s changed from %s to %s", what, before[what], now)
		}
	}
	if getUser(operator, user.Id).Shared {
		t.Error("the private space makes the account count as shared")
	}

	platform := "/api/platform/tenants/" + private.String()
	rename := api.UpdateTenantRequest{Version: 1, Name: "Gekapert", Kind: api.Club, Active: false}
	operator.expectError(http.StatusNotFound, "not_found", "PUT", platform, rename)
	operator.expectError(http.StatusNotFound, "not_found", "GET", appFunctionPath(private, ""), nil)
	operator.expectError(http.StatusNotFound, "not_found", "PUT", appFunctionPath(private, "/tasks"), api.UpdateAppFunctionRequest{Enabled: false})

	created := newTenant("Privat", "leitung@example.org")
	created.Kind = "private"
	operator.expectError(http.StatusBadRequest, "invalid", "POST", "/api/platform/tenants", created)
	rename.Kind = "private"
	operator.expectError(http.StatusBadRequest, "invalid", "PUT", "/api/platform/tenants/"+club.String(), rename)
	operator.mustDo(http.StatusCreated, "POST", "/api/platform/tenants", newTenant("Privat", "leitung@example.org"), nil)
	operator.expectError(http.StatusConflict, "conflict", "POST", "/api/platform/tenants", newTenant("PRIVAT", "leitung@example.org"))
}

func TestPrivateSpaceDoesNotLetAnyoneIn(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	club := e.tenant
	zoe, user := signIn(operator, "zoe", notAdmin)
	private := openPrivateSpace(zoe)
	e.tenant = private
	createTask(zoe, privateInput("Zahnarzt"))
	e.tenant = club

	expectOut := func() {
		t.Helper()
		zoe.expectError(http.StatusUnauthorized, "unauthenticated", "GET", tenantPath(private, "tasks"), nil)
		e.client().expectError(http.StatusForbidden, "forbidden", "POST", "/api/auth/login", api.LoginRequest{Username: user.Username, Password: memberPassword})
	}
	expectBack := func() {
		t.Helper()
		zoe = signInAgain(e, user.Username, memberPassword)
		e.tenant = private
		if got := taskTitles(zoe, ""); !slices.Equal(got, []string{"Zahnarzt"}) {
			t.Errorf("private tasks after coming back: %v", got)
		}
		e.tenant = club
	}

	setActive(operator, user, false)
	if rows := e.strings("SELECT user_agent FROM sessions WHERE user_id = $1", user.Id); len(rows) != 0 {
		t.Errorf("%d sessions are left without a club", len(rows))
	}
	expectOut()
	setActive(operator, user, true)
	expectBack()

	path := "/api/platform/tenants/" + club.String()
	suspension := api.UpdateTenantRequest{Version: 1, Name: "TTV Musterhausen", Kind: api.Club, Active: false}
	operator.mustDo(http.StatusOK, "PUT", path, suspension, nil)
	expectOut()

	if me := wholeMe(operator); len(me.Tenants) != 0 {
		t.Fatalf("the operator still has clubs: %+v", me.Tenants)
	}
	e.tenant = openPrivateSpace(operator)
	createTask(operator, privateInput("Steuer"))
	if got := taskTitles(operator, ""); !slices.Equal(got, []string{"Steuer"}) {
		t.Errorf("private tasks of an operator without a club: %v", got)
	}

	suspension.Version, suspension.Active = 2, true
	operator.mustDo(http.StatusOK, "PUT", path, suspension, nil)
	expectBack()
}

func TestPasswordResetStaysAsItWas(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	berta, _ := signIn(operator, "berta", isAdmin)
	zoe, user := signIn(operator, "zoe", notAdmin)
	openPrivateSpace(zoe)
	path := fmt.Sprintf("/t/users/%d/password-reset", user.Id)

	berta.mustDo(http.StatusOK, "POST", path, nil, nil)
	addTenant(e, "Zweitverein", user.Id, notAdmin)
	berta.expectError(http.StatusForbidden, "forbidden", "POST", path, nil)
}

func TestPrivateTasks(t *testing.T) {
	e := newTaskEnv(t)
	club := e.tenant
	office := createOffice(e.admin, e.youth.Id, api.OfficeInput{Name: "Jugendwart", HolderId: &e.maxID})
	ofClub := taskInput(e.youth.Id, "Trikots")
	ofClub.ResponsibleId = &e.zoeID
	createTask(e.zoe, ofClub)
	private := openPrivateSpace(e.zoe)
	e.tenant = private

	expectOwn := func(d api.TaskDetail) {
		t.Helper()
		if d.Task.Area.Id == e.youth.Id || d.Task.Office != nil || d.Task.Deputy != nil || d.Task.Responsible == nil ||
			d.Task.Responsible.Id != e.zoeID || !d.Task.Responsible.HasAccess || !d.Task.CanEdit {
			t.Errorf("unexpected private task: %+v", d.Task)
		}
	}
	expectOwn(createTask(e.zoe, privateInput("Zahnarzt")))
	in := privateInput("Garten")
	in.AreaId, in.OfficeId, in.ResponsibleId, in.DeputyId = &e.youth.Id, &office.Id, &e.maxID, &e.maxID
	in.Status = ptr(api.NewTaskStatus("idea"))
	task := createTask(e.zoe, in)
	expectOwn(task)

	change := api.UpdateTaskRequest{Version: task.Task.Version, Title: "Garten umgraben", Priority: "important"}
	task = changeTask(e.zoe, "PUT", task, "", change)
	expectOwn(task)
	change.OfficeId, change.ResponsibleId, change.DeputyId = &office.Id, &e.maxID, &e.maxID
	if again := changeTask(e.zoe, "PUT", task, "", change); again.Task.Version != task.Task.Version {
		t.Error("what the private space ignores counts as a change")
	}

	assignment := api.TaskStepAssignment{OfficeId: &office.Id, ResponsibleId: &e.maxID, DueDate: day("2027-02-01")}
	expectStep := func(due string) {
		t.Helper()
		if s := task.Steps[0]; s.Office != nil || s.Responsible != nil || s.Deputy != nil || s.DueDate == nil || s.DueDate.String() != due {
			t.Errorf("unexpected private step: %+v", s)
		}
	}
	e.zoe.mustDo(http.StatusCreated, "POST", taskPath(task, "/steps"),
		api.AddTaskStepRequest{Version: task.Task.Version, Title: "Spaten kaufen", Assignment: &assignment}, &task)
	expectStep("2027-02-01")
	assignment.DueDate = day("2027-01-15")
	task = changeTask(e.zoe, "PUT", task, "/steps/"+task.Steps[0].Id.String(),
		api.UpdateTaskStepRequest{Version: task.Task.Version, Title: "Spaten leihen", Assignment: &assignment})
	expectStep("2027-01-15")
	var people []api.UserRef
	e.zoe.mustDo(http.StatusOK, "GET", fmt.Sprintf("/t/task-assignees?areaId=%d", e.youth.Id), nil, &people)
	if len(people) != 1 || people[0].Id != e.zoeID {
		t.Errorf("people in the private space: %+v", people)
	}
	if got := taskOffices(e.zoe, e.youth.Id); len(got) != 0 {
		t.Errorf("offices in the private space: %+v", got)
	}

	home, family := createLabel(e.zoe, "Zuhause"), createLabel(e.zoe, "Familie")
	change.Version, change.LabelIds = task.Task.Version, &[]uuid.UUID{home.Id}
	task = changeTask(e.zoe, "PUT", task, "", change)
	e.zoe.mustDo(http.StatusOK, "PUT", labelPath(family, ""), api.UpdateTaskLabelRequest{Version: 1, Name: "Haushalt"}, nil)
	e.zoe.mustDo(http.StatusOK, "POST", labelPath(home, "/merge"), api.MergeTaskLabelRequest{Version: 1, IntoId: family.Id}, nil)
	if got := listLabels(e.zoe); len(got) != 1 || got[0].Name != "Haushalt" || got[0].Tasks == nil || *got[0].Tasks != 1 {
		t.Errorf("private labels: %+v", got)
	}
	e.zoe.mustDo(http.StatusNoContent, "DELETE", labelPath(family, ""), nil, nil)
	comment(e.zoe, task, "Regenwetter abwarten")

	e.tenant = club
	e.zoe.expectError(http.StatusNotFound, "not_found", "GET", taskPath(task, ""), nil)
	if got := taskTitles(e.admin, "?includeClosed=true"); !slices.Equal(got, []string{"Trikots"}) {
		t.Errorf("tasks of the club: %v", got)
	}

	titles := func(c *client, query string) string {
		t.Helper()
		var out []string
		for _, own := range myTasks(c, query) {
			if own.Private != (own.Tenant.Id == private) {
				t.Errorf("%s of %s has private = %v", own.Title, own.Tenant.Name, own.Private)
			}
			out = append(out, own.Title)
		}
		return strings.Join(out, ", ")
	}
	for _, query := range []string{"", "?includePrivate=false"} {
		if got := titles(e.zoe, query); got != "Trikots" {
			t.Errorf("own tasks with %q: %s", query, got)
		}
	}
	if got := titles(e.zoe, "?includePrivate=true"); got != "Garten umgraben, Trikots, Zahnarzt" {
		t.Errorf("own tasks with private ones: %s", got)
	}
	for _, c := range []*client{e.max, e.admin} {
		if got := titles(c, "?includePrivate=true"); got != "" {
			t.Errorf("somebody else gets %s", got)
		}
	}
}

func TestPrivateActivityLeavesNoGapsInIDs(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchTasks(admin, true)
	zoe, zoeUser := signIn(admin, "zoe", notAdmin)
	max, maxUser := signIn(admin, "max", notAdmin)
	club := e.tenant

	next := func(name string) (areaID, auditID int64) {
		t.Helper()
		area := createArea(admin, name)
		var page api.AuditPage
		admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
		return area.Id, page.Entries[0].Id
	}
	counters := func() []string {
		t.Helper()
		return e.strings(`SELECT schemaname || '.' || sequencename || ' ' || COALESCE(last_value, 0) FROM pg_sequences
			WHERE sequencename <> 'private_audit_log_id_seq' ORDER BY 1`)
	}
	bePrivate := func(c *client, owner api.User) {
		t.Helper()
		e.tenant = openPrivateSpace(c)
		for _, title := range []string{"Zahnarzt", "Garten", "Steuer", "Keller", "Auto"} {
			task := comment(c, addStep(c, createTask(c, privateInput(title)), "Anfangen"), "Bald")
			if task.Task.Area.Id != -owner.Id {
				t.Errorf("%s sees the area %d, which may tell how many others there are", owner.DisplayName, task.Task.Area.Id)
			}
		}
		createLabel(c, "Familie")
		e.tenant = club
	}

	area1, audit1 := next("Jugend")
	area2, audit2 := next("Damen")
	before := counters()
	bePrivate(zoe, zoeUser)
	bePrivate(max, maxUser)
	if after := counters(); !slices.Equal(after, before) {
		t.Errorf("private activity advances shared counters from %v to %v", before, after)
	}
	area3, audit3 := next("Herren")
	if area3-area2 != area2-area1 {
		t.Errorf("area ids %d, %d, %d: private activity leaves a gap", area1, area2, area3)
	}
	if audit3-audit2 != audit2-audit1 {
		t.Errorf("audit ids %d, %d, %d: private activity leaves a gap", audit1, audit2, audit3)
	}
}

func TestClubTasksNeedAnArea(t *testing.T) {
	e := newTaskEnv(t)
	e.zoe.expectError(http.StatusBadRequest, "invalid", "POST", "/t/tasks", privateInput("Trikots"))
	task := createTask(e.zoe, taskInput(e.youth.Id, "Trikots"))
	change := updateOfTask(task)
	change.AreaId = nil
	e.zoe.expectError(http.StatusBadRequest, "invalid", "PUT", taskPath(task, ""), change)
}

func TestMigrationBackKeepsPrivateSpaces(t *testing.T) {
	e := newEnv(t)
	private := openPrivateSpace(setupAdmin(t, e))
	if err := database.MigrateTo(e.owner.Config().ConnString(), 39); err == nil {
		t.Error("the release before would show private spaces as clubs")
	}
	if rows := e.strings("SELECT kind FROM tenants WHERE id = $1", private); !slices.Equal(rows, []string{"private"}) {
		t.Errorf("the private space is now %v", rows)
	}
}

// The permissions of the private space are those of the release that brought it, as text. Do not add new ones here:
// if this fails, a migration has to give the new permission to the department private of the spaces that exist.
func TestMigrationsKeepPrivateSpacesComplete(t *testing.T) {
	e := newEnv(t)
	_, user := signIn(setupAdmin(t, e), "zoe", notAdmin)
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 40); err != nil {
		t.Fatal(err)
	}
	private := uuid.New()
	e.exec(fmt.Sprintf(`INSERT INTO tenants (id, name, kind, owner_id) VALUES ('%s', 'Privat', 'private', %d)`, private, user.Id))
	e.exec(fmt.Sprintf(`INSERT INTO departments (tenant_id, key, name) VALUES ('%s', 'private', 'Privat')`, private))
	for _, permission := range []string{"tasks.create", "tasks.labels", "tasks.manage", "tasks.read"} {
		e.exec(fmt.Sprintf(`INSERT INTO department_permissions (tenant_id, department_key, permission) VALUES ('%s', 'private', '%s')`, private, permission))
	}
	if err := database.Migrate(url); err != nil {
		t.Fatal(err)
	}

	var want []string
	for _, p := range catalog(t) {
		if p.AppFunction == "tasks" {
			want = append(want, p.Key)
		}
	}
	slices.Sort(want)
	if got := permissionsOf(e, private, "private"); !slices.Equal(got, want) {
		t.Errorf("a private space from before has %v after all migrations, want %v", got, want)
	}
}
