package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
)

func withDepartments(u api.User, departments ...api.Department) api.UpdateUserRequest {
	return api.UpdateUserRequest{
		Version: u.Version, DisplayName: u.DisplayName, Admin: u.Admin, Active: u.Active, Departments: departments, AreaIds: u.AreaIds,
	}
}

func TestDepartmentsAreAssignedAndRecorded(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "berta@example.org", DisplayName: "Berta", Admin: notAdmin,
		Departments: []api.Department{"youth", "board", "youth"}, AreaIds: []int64{},
	}, &created)
	berta := created.User
	if want := []api.Department{"board", "youth"}; !slices.Equal(berta.Departments, want) {
		t.Fatalf("departments = %v, want %v", berta.Departments, want)
	}
	if got := getUser(admin, berta.Id); !slices.Equal(got.Departments, berta.Departments) {
		t.Fatalf("listed departments = %v", got.Departments)
	}

	path := fmt.Sprintf("/t/users/%d", berta.Id)
	admin.mustDo(http.StatusOK, "PUT", path, withDepartments(berta, "youth", "board"), nil)
	if n := auditCount(e, "user.updated"); n != 0 {
		t.Fatalf("another order is no change, but %d entries were recorded", n)
	}

	var changed api.User
	admin.mustDo(http.StatusOK, "PUT", path, withDepartments(berta, "finance"), &changed)
	if !slices.Equal(changed.Departments, []api.Department{"finance"}) || changed.Version == berta.Version {
		t.Fatalf("unexpected account after change: %+v", changed)
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); page.Entries[0].Action != "user.updated" ||
		!strings.Contains(got, "departments:[board youth]") || !strings.Contains(got, "departments:[finance]") {
		t.Fatalf("change not recorded with before and after: %s", got)
	}

	admin.expectError(http.StatusConflict, "outdated", "PUT", path, withDepartments(berta, "sports"))
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, withDepartments(changed, "treasurer"))
	admin.mustDo(http.StatusOK, "PUT", path, withDepartments(changed, []api.Department{}...), nil)
}

func TestDepartmentsAreManagedByAdminsOfTheTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	contributor, berta := signIn(admin, "berta", notAdmin)
	path := fmt.Sprintf("/t/users/%d", berta.Id)
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", path, withDepartments(berta, "board"))

	other := addTenant(e, "Anderer Verein", adminID(admin), isAdmin)
	foreign := tenantPath(other, fmt.Sprintf("users/%d", berta.Id))
	admin.expectError(http.StatusNotFound, "not_found", "PUT", foreign, withDepartments(berta, "board"))
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", foreign, withDepartments(berta, "board"))
}

func TestDepartmentsBelongToOneTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", notAdmin)
	other := addTenant(e, "Anderer Verein", adminID(admin), isAdmin)
	addMember(e, other, berta.Id, notAdmin)

	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", berta.Id), withDepartments(berta, "board"), nil)

	var users []api.User
	admin.mustDo(http.StatusOK, "GET", tenantPath(other, "users"), nil, &users)
	for _, u := range users {
		if slices.Contains(u.Departments, "board") {
			t.Errorf("departments leaked into another tenant: %+v", u)
		}
	}
}

func standardDepartments(e *env, tenant uuid.UUID) []string {
	e.t.Helper()
	rows, err := e.owner.Query(e.t.Context(), `SELECT name FROM departments WHERE tenant_id = $1 AND standard AND active`, tenant)
	if err != nil {
		e.t.Fatal(err)
	}
	names, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		e.t.Fatal(err)
	}
	slices.Sort(names)
	return names
}

// In byte order, as slices.Sort leaves them.
var standardDepartmentNames = []string{
	"Arbeitseinsätze", "Finanzen", "Infrastruktur & Material", "Jugend", "Mitgliederverwaltung",
	"Sponsoring", "Sport", "Veranstaltungen", "Vorstandschaft", "Öffentlichkeitsarbeit",
}

func TestNewTenantsGetTheStandardDepartments(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	if got := standardDepartments(e, e.tenant); !slices.Equal(got, standardDepartmentNames) {
		t.Fatalf("first tenant has %v", got)
	}

	var created api.CreatedTenant
	admin.mustDo(http.StatusCreated, "POST", "/api/platform/tenants", api.CreateTenantRequest{
		Name: "Zweitverein", Kind: api.Club, AdminUsername: "zoe@example.org", AdminDisplayName: "Zoe",
	}, &created)
	if got := standardDepartments(e, created.Tenant.Id); !slices.Equal(got, standardDepartmentNames) {
		t.Fatalf("second tenant has %v", got)
	}
}

func TestMigrationRenamesTheBoard(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	second := addTenant(e, "Zweitverein", adminID(admin), isAdmin)
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 32); err != nil {
		t.Fatal(err)
	}
	if got := e.strings(`SELECT DISTINCT name FROM departments WHERE key = 'board'`); !slices.Equal(got, []string{"Vorstand"}) {
		t.Fatalf("going back names the board %v", got)
	}
	e.exec(fmt.Sprintf(`INSERT INTO departments (tenant_id, key, name) VALUES ('%s', 'own', 'vorstandschaft')`, second))
	if err := database.Migrate(url); err != nil {
		t.Fatal(err)
	}
	got := e.strings(`SELECT t.name || ': ' || d.name FROM departments d JOIN tenants t ON t.id = d.tenant_id WHERE d.key IN ('board', 'own') ORDER BY 1`)
	want := []string{"TTV Musterhausen: Vorstandschaft", "Zweitverein: Vorstandschaft", "Zweitverein: vorstandschaft 2"}
	if !slices.Equal(got, want) {
		t.Fatalf("departments after the migration: %v, want %v", got, want)
	}
}

func TestMigrationKeepsAssignments(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 26); err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE memberships SET departments = '{board,youth}'`)
	if err := database.MigrateTo(url, 27); err != nil {
		t.Fatal(err)
	}

	rows, err := e.owner.Query(t.Context(), `SELECT department_key FROM membership_departments WHERE tenant_id = $1 ORDER BY 1`, e.tenant)
	if err != nil {
		t.Fatal(err)
	}
	keys, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(keys, []string{"board", "youth"}) {
		t.Fatalf("assignments after the migration: %v", keys)
	}
	before := slices.Clone(standardDepartmentNames)
	before[slices.Index(before, "Vorstandschaft")] = "Vorstand"
	if got := standardDepartments(e, e.tenant); !slices.Equal(got, before) {
		t.Fatalf("departments after the migration: %v", got)
	}
}
