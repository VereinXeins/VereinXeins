package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

func storedAdmin(e *env, userID int64) []string {
	return e.strings(`SELECT role || ' ' || admin FROM memberships WHERE tenant_id = $1 AND user_id = $2`, e.tenant, userID)
}

func TestAdminIsAFlagOfTheAccount(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	if got := storedAdmin(e, adminID(admin)); !slices.Equal(got, []string{"admin true"}) {
		t.Fatalf("the first account is stored as %v", got)
	}

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "carl@example.org", DisplayName: "Carl", Admin: isAdmin, Departments: []api.Department{}, AreaIds: []int64{},
	}, &created)
	carl := created.User
	if !carl.Admin || carl.Role != api.Admin || !slices.Equal(storedAdmin(e, carl.Id), []string{"admin true"}) {
		t.Fatalf("unexpected admin: %+v, stored %v", carl, storedAdmin(e, carl.Id))
	}

	path := fmt.Sprintf("/t/users/%d", carl.Id)
	var demoted api.User
	admin.mustDo(http.StatusOK, "PUT", path, api.UpdateUserRequest{
		Version: carl.Version, DisplayName: carl.DisplayName, Admin: notAdmin, Active: true, Departments: []api.Department{}, AreaIds: []int64{},
	}, &demoted)
	if demoted.Admin || demoted.Role != api.Contributor || !slices.Equal(storedAdmin(e, carl.Id), []string{"contributor false"}) {
		t.Fatalf("unexpected account after losing admin: %+v, stored %v", demoted, storedAdmin(e, carl.Id))
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); !strings.Contains(got, "admin:true") || !strings.Contains(got, "admin:false") {
		t.Fatalf("change not recorded with before and after: %s", got)
	}

	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	if !me.Tenants[0].Admin || me.Tenants[0].Role != api.Admin {
		t.Fatalf("the own tenant says %+v", me.Tenants[0])
	}
}

func TestInterfaceOfThePreviousReleaseStillSendsARole(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	role, other := api.Admin, api.Contributor

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "carl@example.org", DisplayName: "Carl", Role: &role, Departments: []api.Department{}, AreaIds: []int64{},
	}, &created)
	if !created.User.Admin {
		t.Fatalf("role admin did not make an admin: %+v", created.User)
	}
	path := fmt.Sprintf("/t/users/%d", created.User.Id)
	var changed api.User
	admin.mustDo(http.StatusOK, "PUT", path, api.UpdateUserRequest{
		Version: created.User.Version, DisplayName: "Carl", Role: &other, Active: true, Departments: []api.Department{}, AreaIds: []int64{},
	}, &changed)
	if changed.Admin {
		t.Fatalf("role contributor left an admin: %+v", changed)
	}
	var both api.User
	admin.mustDo(http.StatusOK, "PUT", path, api.UpdateUserRequest{
		Version: changed.Version, DisplayName: "Carl", Admin: isAdmin, Role: &other, Active: true, Departments: []api.Department{}, AreaIds: []int64{},
	}, &both)
	if !both.Admin {
		t.Fatalf("admin does not win over role: %+v", both)
	}
	changed = both
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, api.UpdateUserRequest{
		Version: changed.Version, DisplayName: "Carl", Active: true, Departments: []api.Department{}, AreaIds: []int64{},
	})

	var plain api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "dora@example.org", DisplayName: "Dora", Departments: []api.Department{}, AreaIds: []int64{},
	}, &plain)
	if plain.User.Admin {
		t.Fatalf("an account is an admin without being asked for: %+v", plain.User)
	}
}

func TestMigrationTakesAdminsFromTheRole(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", api.Contributor)
	signIn(admin, "carl", api.Contributor)
	url := e.owner.Config().ConnString()
	if err := database.MigrateTo(url, 29); err != nil {
		t.Fatal(err)
	}
	e.exec(fmt.Sprintf(`UPDATE memberships SET role = 'admin' WHERE user_id = %d`, berta.Id))
	if err := database.Migrate(url); err != nil {
		t.Fatal(err)
	}
	got := e.strings(`SELECT u.username || ' ' || m.admin FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = $1 ORDER BY 1`, e.tenant)
	want := []string{"admin@example.org true", "berta@example.org true", "carl@example.org false"}
	if !slices.Equal(got, want) {
		t.Fatalf("admins after the migration: %v, want %v", got, want)
	}
}

func TestStartAdoptsRolesThePreviousReleaseWrote(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", api.Contributor)
	_, carl := signIn(admin, "carl", api.Admin)
	e.exec(fmt.Sprintf(`UPDATE memberships SET role = 'admin' WHERE user_id = %d`, berta.Id))
	e.exec(fmt.Sprintf(`UPDATE memberships SET role = 'contributor' WHERE user_id = %d`, carl.Id))

	if err := users.AdoptRoles(t.Context(), e.app); err != nil {
		t.Fatal(err)
	}
	if b, c := getUser(admin, berta.Id), getUser(admin, carl.Id); !b.Admin || c.Admin || b.Version == berta.Version {
		t.Fatalf("after the start berta is %+v and carl %+v", b, c)
	}

	// The next release marks the role as no longer written by giving it a default.
	e.exec(`ALTER TABLE memberships ALTER COLUMN role SET DEFAULT 'contributor'`)
	e.exec(fmt.Sprintf(`UPDATE memberships SET role = 'contributor' WHERE user_id = %d`, berta.Id))
	if err := users.AdoptRoles(t.Context(), e.app); err != nil {
		t.Fatal(err)
	}
	if !getUser(admin, berta.Id).Admin {
		t.Fatal("a role nobody writes any more took the admin flag away")
	}
}
