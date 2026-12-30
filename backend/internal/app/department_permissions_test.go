package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func getDepartment(admin *client, key string) api.DepartmentDetail {
	admin.env.t.Helper()
	var d api.DepartmentDetail
	admin.mustDo(http.StatusOK, "GET", "/t/departments/"+key, nil, &d)
	return d
}

func permissionsInput(d api.DepartmentInfo, permissions ...string) api.SetDepartmentPermissionsRequest {
	return api.SetDepartmentPermissionsRequest{Version: d.Version, Permissions: append([]string{}, permissions...)}
}

func TestAdminsSetPermissionsOfADepartment(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	auditor, user := memberWith(admin)
	own := getDepartment(admin, user.Departments[0])
	if len(own.Permissions) != 0 {
		t.Fatalf("unexpected start: %+v", own)
	}
	auditor.expectMissing("Protokoll lesen", "GET", "/t/audit", nil)

	path := "/t/departments/" + own.Department.Key + "/permissions"
	var changed api.DepartmentDetail
	admin.mustDo(http.StatusOK, "PUT", path, permissionsInput(own.Department, "members.read", "audit.read", "audit.read"), &changed)
	if want := []string{"audit.read", "members.read"}; !slices.Equal(changed.Permissions, want) || changed.Department.Version != own.Department.Version+1 {
		t.Fatalf("unexpected department after the change: %+v", changed)
	}
	if got := getDepartment(admin, own.Department.Key); !slices.Equal(got.Permissions, changed.Permissions) {
		t.Fatalf("read permissions = %v", got.Permissions)
	}
	auditor.mustDo(http.StatusOK, "GET", "/t/audit", nil, nil)

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); page.Entries[0].Action != "department.permissions_changed" ||
		!strings.Contains(got, "before:map[permissions:[]]") || !strings.Contains(got, "after:map[permissions:[audit.read members.read]]") {
		t.Fatalf("change not recorded with before and after: %s %s", page.Entries[0].Action, got)
	}

	var same api.DepartmentDetail
	admin.mustDo(http.StatusOK, "PUT", path, permissionsInput(own.Department, "members.read", "audit.read"), &same)
	if n := auditCount(e, "department.permissions_changed"); n != 1 || same.Department.Version != changed.Department.Version {
		t.Fatalf("the same permissions are no change, but there are %d entries and version %d", n, same.Department.Version)
	}

	admin.expectError(http.StatusConflict, "outdated", "PUT", path, permissionsInput(own.Department, "members.read"))
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, permissionsInput(changed.Department, "members.delete"))
	admin.expectError(http.StatusNotFound, "not_found", "PUT", "/t/departments/unbekannt/permissions", permissionsInput(changed.Department))
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/t/departments/unbekannt", nil)

	admin.mustDo(http.StatusOK, "PUT", path, permissionsInput(changed.Department), nil)
	auditor.expectMissing("Protokoll lesen", "GET", "/t/audit", nil)

	var off api.DepartmentInfo
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/"+own.Department.Key, departmentUpdate(getDepartment(admin, own.Department.Key).Department, own.Department.Name, false), &off)
	admin.mustDo(http.StatusOK, "PUT", path, permissionsInput(off, "audit.read"), &changed)
	if !slices.Equal(changed.Permissions, []string{"audit.read"}) {
		t.Fatalf("an inactive department keeps what is set for later: %+v", changed)
	}
	auditor.expectMissing("Protokoll lesen", "GET", "/t/audit", nil)

	board := getDepartment(admin, "board")
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/board/permissions", permissionsInput(board.Department, "members.read"), &changed)
	if !slices.Equal(changed.Permissions, []string{"members.read"}) {
		t.Fatalf("standard departments can be changed too: %+v", changed)
	}
}

func TestPermissionsAreSetByAdminsOfTheTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	contributor, _ := signIn(admin, "berta", api.Contributor)
	board := getDepartment(admin, "board").Department

	contributor.expectError(http.StatusForbidden, "forbidden", "GET", "/t/permissions", nil)
	contributor.expectError(http.StatusForbidden, "forbidden", "GET", "/t/departments/board", nil)
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/departments/board/permissions", permissionsInput(board, "audit.read"))

	own := createDepartment(admin, "Festausschuss")
	other := addTenant(e, "Anderer Verein", adminID(admin), api.Admin)
	contributor.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(other, "permissions"), nil)
	contributor.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(other, "departments/board"), nil)
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", tenantPath(other, "departments/board/permissions"), permissionsInput(board))
	admin.expectError(http.StatusNotFound, "not_found", "GET", tenantPath(other, "departments/"+own.Key), nil)
	admin.expectError(http.StatusNotFound, "not_found", "PUT", tenantPath(other, "departments/"+own.Key+"/permissions"), permissionsInput(own))
	admin.mustDo(http.StatusOK, "PUT", tenantPath(other, "departments/board/permissions"), permissionsInput(board), nil)
	if got := permissionsOf(e, e.tenant, "board"); len(got) == 0 {
		t.Fatal("a change in another tenant reached this one")
	}

	onlyDepartments(admin, adminID(admin))
	var list []api.PermissionInfo
	admin.mustDo(http.StatusOK, "GET", "/t/permissions", nil, &list)
	if len(list) == 0 || list[0].Key != "members.read" || list[0].Group != "Mitglieder" || len(list[0].Standard) != 10 || !list[0].Collaboration {
		t.Fatalf("unexpected catalogue: %+v", list)
	}
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/board/permissions", permissionsInput(board, "audit.read"), nil)
}

func TestPermissionsOfSwitchedOffModulesStay(t *testing.T) {
	e := newTaskEnv(t)
	admin := e.admin
	if got := permissionsOf(e.env, e.tenant, "youth"); !slices.Contains(got, "surveys.create") || !slices.Contains(got, "tasks.read") {
		t.Fatalf("unexpected start: %v", got)
	}

	var list []api.PermissionInfo
	admin.mustDo(http.StatusOK, "GET", "/t/permissions", nil, &list)
	keys := []string{}
	for _, p := range list {
		keys = append(keys, p.Key)
	}
	if slices.Contains(keys, "surveys.create") || !slices.Contains(keys, "tasks.read") {
		t.Fatalf("the catalogue lists %v", keys)
	}

	youth := getDepartment(admin, "youth")
	if slices.Contains(youth.Permissions, "surveys.create") {
		t.Fatalf("the department shows %v", youth.Permissions)
	}
	path := "/t/departments/youth/permissions"
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, permissionsInput(youth.Department, "surveys.create"))
	admin.mustDo(http.StatusOK, "PUT", path, permissionsInput(youth.Department, "tasks.read"), nil)
	if got, want := permissionsOf(e.env, e.tenant, "youth"), []string{"surveys.create", "tasks.read"}; !slices.Equal(got, want) {
		t.Fatalf("stored permissions = %v, want %v", got, want)
	}
}

func TestDepartmentsStartWithTheChosenPermissions(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	previous := createDepartment(admin, "Wie bisher")
	if got := permissionsOf(e, e.tenant, previous.Key); !slices.Equal(got, collaboration) {
		t.Fatalf("without a choice the department has %v", got)
	}

	create := func(name string, permissions ...string) api.DepartmentInfo {
		t.Helper()
		chosen := append([]string{}, permissions...)
		var d api.DepartmentInfo
		admin.mustDo(http.StatusCreated, "POST", "/t/departments", api.CreateDepartmentRequest{Name: name, Permissions: &chosen}, &d)
		return d
	}
	if got := permissionsOf(e, e.tenant, create("Leer").Key); len(got) != 0 {
		t.Fatalf("an empty choice gives %v", got)
	}
	if got := permissionsOf(e, e.tenant, create("Kassenprüfung", "audit.read").Key); !slices.Equal(got, []string{"audit.read"}) {
		t.Fatalf("the chosen permissions are %v", got)
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); !strings.Contains(got, "permissions:[audit.read]") {
		t.Fatalf("the permissions are not recorded: %s", got)
	}

	unknown := []string{"members.delete"}
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/departments", api.CreateDepartmentRequest{Name: "Falsch", Permissions: &unknown})
	off := []string{"surveys.create"}
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/departments", api.CreateDepartmentRequest{Name: "Aus", Permissions: &off})
}

func TestDepartmentShowsItsPeople(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, zoe := signIn(admin, "zoe", api.Contributor)
	_, anna := signIn(admin, "anna", api.Contributor)
	_, gone := signIn(admin, "gone", api.Contributor)
	for _, u := range []api.User{zoe, anna, gone} {
		giveDepartments(admin, u.Id, "youth")
	}
	left := getUser(admin, gone.Id)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", gone.Id), api.UpdateUserRequest{
		Version: left.Version, DisplayName: left.DisplayName, Admin: &left.Admin, Active: false, Departments: left.Departments, AreaIds: left.AreaIds,
	}, nil)

	names := []string{}
	for _, p := range getDepartment(admin, "youth").People {
		names = append(names, p.DisplayName)
	}
	if !slices.Equal(names, []string{"anna", "zoe"}) {
		t.Fatalf("people = %v", names)
	}
	if got := getDepartment(admin, "finance").People; got == nil || len(got) != 0 {
		t.Fatalf("an empty department lists %v", got)
	}
}

func TestAdminsReadThePermissionsOfAllDepartments(t *testing.T) {
	e := newTaskEnv(t)
	admin := e.admin
	empty := []string{}
	var bare api.DepartmentInfo
	admin.mustDo(http.StatusCreated, "POST", "/t/departments", api.CreateDepartmentRequest{Name: "Chronik", Permissions: &empty}, &bare)

	var grants []api.Grant
	admin.mustDo(http.StatusOK, "GET", "/t/department-permissions", nil, &grants)
	if len(grants) != 12 || grants[0].Department != "board" || grants[10].Department != bare.Key {
		t.Fatalf("one entry per department in their order: %+v", grants)
	}
	if got := grants[10].Permissions; got == nil || len(got) != 0 {
		t.Fatalf("a department without permissions lists %v", got)
	}
	if got, want := grants[3].Permissions, []string{"members.read", "tasks.create", "tasks.read"}; grants[3].Department != "youth" || !slices.Equal(got, want) {
		t.Fatalf("youth has %v without the module for surveys, want %v", got, want)
	}

	e.zoe.expectError(http.StatusForbidden, "forbidden", "GET", "/t/department-permissions", nil)
	other := addTenant(e.env, "Anderer Verein", e.zoeID, api.Contributor)
	e.zoe.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(other, "department-permissions"), nil)
	admin.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(other, "department-permissions"), nil)
}
