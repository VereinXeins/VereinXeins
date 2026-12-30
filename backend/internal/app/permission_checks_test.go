package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

// memberWith signs in a new contributor whose only department has exactly these permissions.
func memberWith(admin *client, permissions ...string) (*client, api.User) {
	e := admin.env
	e.t.Helper()
	name := "p" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
	department := createDepartment(admin, name)
	setPermissions(e, department.Key, permissions...)
	c, user := signIn(admin, name, api.Contributor)
	giveDepartments(admin, user.Id, department.Key)
	return c, getUser(admin, user.Id)
}

func setPermissions(e *env, department string, permissions ...string) {
	e.t.Helper()
	ctx := e.t.Context()
	if _, err := e.owner.Exec(ctx, `DELETE FROM department_permissions WHERE tenant_id = $1 AND department_key = $2`, e.tenant, department); err != nil {
		e.t.Fatal(err)
	}
	_, err := e.owner.Exec(ctx, `INSERT INTO department_permissions (tenant_id, department_key, permission) SELECT $1, $2, unnest($3::text[])`, e.tenant, department, permissions)
	if err != nil {
		e.t.Fatal(err)
	}
}

// expectMissing checks that the refusal names the permission, so people know what to ask their admins for.
func (c *client) expectMissing(permission, method, path string, body any) {
	c.env.t.Helper()
	var e api.Error
	if got := c.do(method, path, body, &e); got != http.StatusForbidden || e.Code != "forbidden" || !strings.Contains(e.Message, "„"+permission+"“") {
		c.env.t.Fatalf("%s %s: got %d %q (%s), want a refusal that names %q", method, path, got, e.Code, e.Message, permission)
	}
}

func TestCorePermissionsAreChecked(t *testing.T) {
	sandbox, _ := startSandbox(t)
	e := newMailEnv(t, sandbox)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV Musterhausen")
	member := createMember(admin, "Mia")
	offices := fmt.Sprintf("/t/areas/%d/offices", area.Id)

	cases := []struct {
		permission, name, method, path string
		body                           any
		status                         int
	}{
		{"members.read", "Mitglieder lesen", "GET", "/t/members", nil, http.StatusOK},
		{"members.manage", "Mitglieder verwalten", "POST", "/t/members", api.CreateMemberRequest{FirstName: "Neu", LastName: "Fantasie", TargetGroups: []api.TargetGroup{}}, http.StatusCreated},
		{"members.manage", "Mitglieder verwalten", "PUT", fmt.Sprintf("/t/members/%s", member.Id), updateOf(member), http.StatusOK},
		{"areas.manage", "Bereiche und Ämter verwalten", "POST", "/t/areas", api.AreaInput{Name: "Neuer Bereich"}, http.StatusCreated},
		{"areas.manage", "Bereiche und Ämter verwalten", "POST", offices, api.OfficeInput{Name: "Kassenwart"}, http.StatusCreated},
		{"channels.manage", "Kanäle verwalten", "PUT", "/t/channels/whatsapp", channelInput(1, true, ""), http.StatusOK},
		{"mailbox.manage", "Postfach verwalten", "GET", "/t/mailbox", nil, http.StatusOK},
		{"mailbox.manage", "Postfach verwalten", "PUT", "/t/mailbox", mailboxInput(0, "geheim"), http.StatusOK},
		{"audit.read", "Protokoll lesen", "GET", "/t/audit", nil, http.StatusOK},
	}
	without, _ := memberWith(admin)
	for _, c := range cases {
		without.expectMissing(c.name, c.method, c.path, c.body)
		with, _ := memberWith(admin, c.permission)
		with.mustDo(c.status, c.method, c.path, c.body, nil)
	}
}

func TestAdminsWithoutDepartmentOnlyManageAccounts(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	createArea(admin, "TTV Musterhausen")
	resting := createArea(admin, "Ruhender Bereich")
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/areas/%d", resting.Id), api.UpdateAreaRequest{Version: resting.Version, Name: resting.Name, Active: false}, nil)
	onlyDepartments(admin, adminID(admin))

	admin.mustDo(http.StatusOK, "GET", "/t/users", nil, nil)
	admin.mustDo(http.StatusOK, "GET", "/t/departments", nil, nil)
	createDepartment(admin, "Festausschuss")
	var assignable []api.Area
	admin.mustDo(http.StatusOK, "GET", "/t/assignable-areas", nil, &assignable)
	if len(assignable) != 2 {
		t.Fatalf("an admin assigns areas under accounts and is offered %d of 2", len(assignable))
	}
	if got := listAreas(admin); len(got) != 0 {
		t.Fatalf("an admin without areas lists %+v, although their offices and tasks are closed to them", got)
	}

	admin.expectMissing("Mitglieder lesen", "GET", "/t/members", nil)
	admin.expectMissing("Protokoll lesen", "GET", "/t/audit", nil)
	admin.expectMissing("Kanäle verwalten", "PUT", "/t/channels/whatsapp", channelInput(1, true, ""))
	admin.expectMissing("Postfach verwalten", "GET", "/t/mailbox", nil)
	admin.expectMissing("Bereiche und Ämter verwalten", "POST", "/t/areas", api.AreaInput{Name: "Neu"})
}

func TestDeactivatedDepartmentsGrantNothingAtOnce(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	member, user := memberWith(admin, "audit.read")
	member.mustDo(http.StatusOK, "GET", "/t/audit", nil, nil)

	var department api.DepartmentInfo
	for _, d := range listDepartments(admin) {
		if d.Key == user.Departments[0] {
			department = d
		}
	}
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/"+department.Key, departmentUpdate(department, department.Name, false), nil)
	member.expectMissing("Protokoll lesen", "GET", "/t/audit", nil)
}

func TestManagingMembersIncludesReading(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	manager, _ := memberWith(admin, "members.manage")
	createMember(manager, "Mia")
	var list []api.Member
	manager.mustDo(http.StatusOK, "GET", "/t/members", nil, &list)
	if len(list) != 1 {
		t.Fatalf("who manages members sees %d of 1", len(list))
	}
}

func TestOfficesOfOtherAreasNeedTheRight(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	own := createArea(admin, "Eigener Bereich")
	other := createArea(admin, "Fremder Bereich")
	resting := createArea(admin, "Ruhender Bereich")
	offices := func(a api.Area) string { return fmt.Sprintf("/t/areas/%d/offices", a.Id) }

	member, user := memberWith(admin)
	manager, _ := memberWith(admin, "areas.manage")
	assignAreas(admin, user, own.Id, resting.Id)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/areas/%d", resting.Id), api.UpdateAreaRequest{Version: resting.Version, Name: resting.Name, Active: false}, nil)

	member.mustDo(http.StatusOK, "GET", offices(own), nil, nil)
	member.expectError(http.StatusForbidden, "forbidden", "GET", offices(other), nil)
	member.expectError(http.StatusForbidden, "forbidden", "GET", offices(resting), nil)
	if got := listAreas(member); len(got) != 1 || got[0].Id != own.Id {
		t.Fatalf("a member without the permission lists %+v", got)
	}
	for _, a := range []api.Area{own, other, resting} {
		manager.mustDo(http.StatusOK, "GET", offices(a), nil, nil)
	}
	if got := listAreas(manager); len(got) != 3 {
		t.Fatalf("who manages areas lists %d of 3", len(got))
	}
}

func TestAdminsKeepAssignedAreas(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV Musterhausen")
	self := getUser(admin, adminID(admin))
	assignAreas(admin, self, area.Id)
	if got := getUser(admin, self.Id).AreaIds; len(got) != 1 || got[0] != area.Id {
		t.Fatalf("areas of the admin after saving: %v", got)
	}
}

func TestOverviewShowsAssignedAreas(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	own := createArea(admin, "Eigener Bereich")
	createArea(admin, "Fremder Bereich")
	member, user := memberWith(admin)
	manager, _ := memberWith(admin, "areas.manage")
	assignAreas(admin, user, own.Id)

	count := func(c *client) int {
		var overview []api.TenantOverview
		c.mustDo(http.StatusOK, "GET", "/api/overview", nil, &overview)
		return len(overview[0].Areas)
	}
	if got := count(member); got != 1 {
		t.Errorf("a member sees %d areas in the overview, want the assigned one", got)
	}
	if got := count(manager); got != 2 {
		t.Errorf("who manages areas sees %d areas in the overview, want both", got)
	}
}

func assignAreas(admin *client, u api.User, areaIDs ...int64) {
	admin.env.t.Helper()
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", u.Id), api.UpdateUserRequest{
		Version: u.Version, DisplayName: u.DisplayName, Admin: &u.Admin, Active: u.Active, Departments: u.Departments, AreaIds: areaIDs,
	}, nil)
}

func TestOfficeHoldersAreListedForWhoManagesAreas(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	manager, managing := memberWith(admin, "areas.manage")
	member, _ := memberWith(admin)
	gone := createUser(admin, "gone")
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", gone.Id), api.UpdateUserRequest{
		Version: gone.Version, DisplayName: gone.DisplayName, Admin: &gone.Admin, Active: false, Departments: gone.Departments, AreaIds: gone.AreaIds,
	}, nil)

	var holders []api.UserRef
	manager.mustDo(http.StatusOK, "GET", "/t/office-holders", nil, &holders)
	if len(holders) != 3 {
		t.Fatalf("got %+v, want the three active accounts", holders)
	}
	for _, h := range holders {
		if h.Id == gone.Id {
			t.Fatalf("a deactivated account is offered: %+v", holders)
		}
	}
	member.expectMissing("Bereiche und Ämter verwalten", "GET", "/t/office-holders", nil)

	foreign := addTenant(e, "Fremd", managing.Id, api.Contributor)
	manager.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(foreign, "office-holders"), nil)
}
