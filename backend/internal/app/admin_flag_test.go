package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
)

func storedAdmin(e *env, userID int64) []string {
	return e.strings(`SELECT admin::text FROM memberships WHERE tenant_id = $1 AND user_id = $2`, e.tenant, userID)
}

func TestAdminIsAFlagOfTheAccount(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	if got := storedAdmin(e, adminID(admin)); !slices.Equal(got, []string{"true"}) {
		t.Fatalf("the first account is stored as %v", got)
	}

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "carl@example.org", DisplayName: "Carl", Admin: true, Departments: []api.Department{"youth"}, AreaIds: []int64{},
	}, &created)
	carl := created.User
	if !carl.Admin || !slices.Equal(storedAdmin(e, carl.Id), []string{"true"}) {
		t.Fatalf("unexpected admin: %+v, stored %v", carl, storedAdmin(e, carl.Id))
	}

	path := fmt.Sprintf("/t/users/%d", carl.Id)
	var demoted api.User
	admin.mustDo(http.StatusOK, "PUT", path, api.UpdateUserRequest{
		Version: carl.Version, DisplayName: carl.DisplayName, Admin: false, Active: true, Departments: []api.Department{"youth", "board"}, AreaIds: []int64{},
	}, &demoted)
	if demoted.Admin || !slices.Equal(demoted.Departments, []api.Department{"board", "youth"}) ||
		!slices.Equal(storedAdmin(e, carl.Id), []string{"false"}) {
		t.Fatalf("unexpected account after losing admin: %+v, stored %v", demoted, storedAdmin(e, carl.Id))
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); !strings.Contains(got, "admin:true") || !strings.Contains(got, "admin:false") {
		t.Fatalf("change not recorded with before and after: %s", got)
	}

	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	if !me.Tenants[0].Admin {
		t.Fatalf("the own tenant says %+v", me.Tenants[0])
	}
}

func TestAccountsMustSayWhetherTheyAreAdmins(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", notAdmin)
	withoutFlag := map[string]any{"version": berta.Version, "displayName": "Berta", "role": "admin", "active": true, "departments": []string{}, "areaIds": []int64{}}
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", fmt.Sprintf("/t/users/%d", berta.Id), withoutFlag)
	if getUser(admin, berta.Id).Admin {
		t.Fatal("a role from an old tab made an admin")
	}
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/users",
		map[string]any{"username": "carl@example.org", "displayName": "Carl", "role": "admin", "departments": []string{}, "areaIds": []int64{}})
}

func TestMigrationTakesAdminsFromTheRole(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", notAdmin)
	signIn(admin, "carl", notAdmin)
	first := adminID(admin)
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 29); err != nil {
		t.Fatal(err)
	}
	e.exec(fmt.Sprintf(`UPDATE memberships SET role = 'admin' WHERE user_id IN (%d, %d)`, berta.Id, first))
	if err := database.Migrate(url); err != nil {
		t.Fatal(err)
	}
	got := e.strings(`SELECT u.username || ' ' || m.admin FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = $1 ORDER BY 1`, e.tenant)
	want := []string{"admin@example.org true", "berta@example.org true", "carl@example.org false"}
	if !slices.Equal(got, want) {
		t.Fatalf("admins after the migration: %v, want %v", got, want)
	}
}

func TestGoingBackRestoresRoleAndDepartments(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", notAdmin)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", berta.Id), api.UpdateUserRequest{
		Version: berta.Version, DisplayName: berta.DisplayName, Active: true, Departments: []api.Department{"youth", "board"}, AreaIds: []int64{},
	}, nil)
	if err := database.MigrateTo(e.owner.Config().ConnString(), 30); err != nil {
		t.Fatal(err)
	}
	got := e.strings(`SELECT u.username || ' ' || m.role || ' ' || CASE WHEN m.admin THEN cardinality(m.departments)::text ELSE m.departments::text END FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = $1 ORDER BY 1`, e.tenant)
	if want := []string{"admin@example.org admin 1", "berta@example.org contributor {board,youth}"}; !slices.Equal(got, want) {
		t.Fatalf("roles after going back: %v, want %v", got, want)
	}
}
