package app_test

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

// addTenant creates a second tenant as the app would, and gives an existing account a role in it.
func addTenant(e *env, name string, userID int64, role api.Role) uuid.UUID {
	e.t.Helper()
	id := uuid.New()
	exec := func(sql string, args ...any) {
		e.t.Helper()
		if _, err := e.owner.Exec(context.Background(), sql, args...); err != nil {
			e.t.Fatal(err)
		}
	}
	exec("INSERT INTO tenants (id, name, kind, permissions_seeded) VALUES ($1, $2, 'club', true)", id, name)
	exec(`INSERT INTO departments (tenant_id, key, name, standard) SELECT $1, key, name, true FROM departments WHERE standard AND tenant_id = $2`, id, e.tenant)
	exec(`INSERT INTO department_permissions (tenant_id, department_key, permission)
		SELECT $1, dp.department_key, dp.permission FROM department_permissions dp
		JOIN departments d ON d.tenant_id = dp.tenant_id AND d.key = dp.department_key AND d.standard
		WHERE dp.tenant_id = $2`, id, e.tenant)
	exec("INSERT INTO departments (tenant_id, key, name) VALUES ($1, 'administration', 'Verwaltung')", id)
	exec("INSERT INTO department_permissions (tenant_id, department_key, permission) SELECT $1, 'administration', unnest($2::text[])", id, administration)
	addMember(e, id, userID, role)
	return id
}

// addMember puts admins into the department for admins, if the tenant came from addTenant.
func addMember(e *env, tenant uuid.UUID, userID int64, role api.Role) {
	e.t.Helper()
	ctx := context.Background()
	if _, err := e.owner.Exec(ctx, "INSERT INTO memberships (tenant_id, user_id, role, admin) VALUES ($1, $2, $3, $3 = 'admin')", tenant, userID, role); err != nil {
		e.t.Fatal(err)
	}
	if role != api.Admin {
		return
	}
	for _, sql := range []string{
		`INSERT INTO membership_departments (tenant_id, user_id, department_key)
		 SELECT tenant_id, $2, key FROM departments WHERE tenant_id = $1 AND key = 'administration'`,
		`UPDATE memberships SET departments = '{administration}'
		 WHERE tenant_id = $1 AND user_id = $2 AND EXISTS (SELECT 1 FROM departments WHERE tenant_id = $1 AND key = 'administration')`,
	} {
		if _, err := e.owner.Exec(ctx, sql, tenant, userID); err != nil {
			e.t.Fatal(err)
		}
	}
}

const memberPassword = "eigenes-passwort"

// administrationOf returns the department new tenants get for their admins.
func administrationOf(admin *client) api.Department {
	admin.env.t.Helper()
	for _, d := range listDepartments(admin) {
		if d.Name == "Verwaltung" {
			return d.Key
		}
	}
	admin.env.t.Fatal("the tenant has no department for admins")
	return ""
}

// signIn creates an account in the first tenant and signs it in with its own password. Admins join the
// department for admins, as the first one does.
func signIn(admin *client, username string, role api.Role) (*client, api.User) {
	admin.env.t.Helper()
	departments := []api.Department{}
	if role == api.Admin {
		departments = append(departments, administrationOf(admin))
	}
	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: username + "@example.org", DisplayName: username, Admin: adminFlag(role), Departments: departments, AreaIds: []int64{},
	}, &created)
	c := admin.env.client()
	c.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: created.User.Username, Password: *created.TemporaryPassword}, nil)
	c.mustDo(http.StatusNoContent, "PUT", "/api/auth/password",
		api.ChangePasswordRequest{CurrentPassword: *created.TemporaryPassword, NewPassword: memberPassword}, nil)
	return c, created.User
}

func adminID(admin *client) int64 {
	admin.env.t.Helper()
	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	return me.User.Id
}

func TestTenantsAreSeparated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	first := e.tenant
	areaA := createArea(admin, "Jugend")
	officeA := createOffice(admin, areaA.Id, api.OfficeInput{Name: "Leitung"})
	zoe := createUser(admin, "zoe", areaA.Id)

	second := addTenant(e, "SV Beispiel", adminID(admin), api.Admin)
	e.tenant = second

	if len(listAreas(admin)) != 0 {
		t.Error("areas of the first tenant are visible in the second")
	}
	areaB := createArea(admin, "Jugend")

	area, office := fmt.Sprintf("/t/areas/%d", areaA.Id), fmt.Sprintf("/t/offices/%d", officeA.Id)
	user := fmt.Sprintf("/t/users/%d", zoe.Id)
	admin.expectError(http.StatusNotFound, "not_found", "PUT", area, api.UpdateAreaRequest{Name: "Gekapert", Active: true})
	admin.expectError(http.StatusNotFound, "not_found", "GET", area+"/offices", nil)
	admin.expectError(http.StatusNotFound, "not_found", "POST", area+"/offices", api.OfficeInput{Name: "Neu"})
	admin.expectError(http.StatusNotFound, "not_found", "PUT", office, api.UpdateOfficeRequest{Name: "Gekapert"})
	admin.expectError(http.StatusNotFound, "not_found", "DELETE", office, nil)
	admin.expectError(http.StatusNotFound, "not_found", "PUT", user, api.UpdateUserRequest{Version: 1, DisplayName: "X", Admin: isAdmin, Active: true, Departments: []api.Department{}, AreaIds: []int64{}})
	admin.expectError(http.StatusNotFound, "not_found", "POST", user+"/password-reset", nil)

	admin.expectError(http.StatusBadRequest, "invalid", "POST", fmt.Sprintf("/t/areas/%d/offices", areaB.Id), api.OfficeInput{Name: "Leitung", HolderId: &zoe.Id})
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/users", api.CreateUserRequest{
		Username: "neu@example.org", DisplayName: "Neu", Admin: notAdmin, Departments: []api.Department{}, AreaIds: []int64{areaA.Id},
	})

	var users []api.User
	admin.mustDo(http.StatusOK, "GET", "/t/users", nil, &users)
	if len(users) != 1 {
		t.Errorf("second tenant lists foreign accounts: %+v", users)
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit", nil, &page)
	if len(page.Entries) != 1 || page.Entries[0].Action != "area.created" {
		t.Errorf("second tenant sees foreign audit entries: %+v", page.Entries)
	}

	e.tenant = first
	if o := listOffices(admin, areaA.Id)[officeA.Id]; o.Name != "Leitung" {
		t.Errorf("office of the first tenant changed: %+v", o)
	}
}

func listAreas(c *client) []api.Area {
	c.env.t.Helper()
	var areas []api.Area
	c.mustDo(http.StatusOK, "GET", "/t/areas", nil, &areas)
	return areas
}

func TestTenantRequiresMembership(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, user := signIn(admin, "berta", api.Admin)
	foreign := addTenant(e, "Fremd", adminID(admin), api.Admin)

	for _, tenant := range []uuid.UUID{foreign, uuid.New()} {
		for _, path := range []string{"areas", "users", "audit"} {
			berta.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(tenant, path), nil)
		}
		berta.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(tenant, "areas"), api.AreaInput{Name: "X"})
	}

	addMember(e, foreign, user.Id, api.Contributor)
	berta.mustDo(http.StatusOK, "GET", tenantPath(foreign, "areas"), nil, nil)
	berta.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(foreign, "users"), nil)
	berta.mustDo(http.StatusOK, "GET", "/t/users", nil, nil)

	if _, err := e.owner.Exec(context.Background(), "UPDATE tenants SET active = false WHERE id = $1", foreign); err != nil {
		t.Fatal(err)
	}
	berta.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(foreign, "areas"), nil)
}

func TestOverviewSpansAllTenants(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	createArea(admin, "Jugend")
	berta, user := signIn(admin, "berta", api.Admin)
	second := addTenant(e, "Zweitverein", user.Id, api.Contributor)

	var overview []api.TenantOverview
	berta.mustDo(http.StatusOK, "GET", "/api/overview", nil, &overview)
	if len(overview) != 2 || len(overview[0].Areas) != 1 || overview[1].Tenant.Id != second ||
		overview[1].Tenant.Role != api.Contributor || len(overview[1].Areas) != 0 {
		t.Errorf("unexpected overview: %+v", overview)
	}
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/overview", nil)
}

func TestExistingAccountJoinsAnotherTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, bernd := signIn(admin, "bernd", api.Admin)
	second := addTenant(e, "Zweitverein", bernd.Id, api.Admin)
	berta, user := signIn(admin, "berta", api.Contributor)
	berndClient := e.client()
	berndClient.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: bernd.Username, Password: memberPassword}, nil)

	e.tenant = second
	var added api.UserWithTemporaryPassword
	req := api.CreateUserRequest{Username: "BERTA@example.org", DisplayName: "Anderer Name", Admin: isAdmin, Departments: []api.Department{}, AreaIds: []int64{}}
	berndClient.mustDo(http.StatusCreated, "POST", "/t/users", req, &added)
	if added.TemporaryPassword != nil || added.User.Id != user.Id || added.User.DisplayName != "berta" || !added.User.Shared {
		t.Errorf("existing account must keep its name and password: %+v", added)
	}
	berndClient.expectError(http.StatusConflict, "conflict", "POST", "/t/users", req)
	berta.mustDo(http.StatusOK, "GET", "/t/users", nil, nil)

	path := fmt.Sprintf("/t/users/%d", user.Id)
	berndClient.expectError(http.StatusForbidden, "forbidden", "POST", path+"/password-reset", nil)
	berndClient.expectError(http.StatusForbidden, "forbidden", "PUT", path, api.UpdateUserRequest{Version: 1, DisplayName: "Gekapert", Admin: isAdmin, Active: true, Departments: []api.Department{}, AreaIds: []int64{}})
	berndClient.mustDo(http.StatusOK, "PUT", path, api.UpdateUserRequest{Version: 1, DisplayName: "berta", Admin: notAdmin, Active: true, Departments: []api.Department{}, AreaIds: []int64{}}, nil)
}

func TestOperatorAccountIsProtectedFromTenantAdmins(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, _ := signIn(admin, "berta", api.Admin)
	berta.expectError(http.StatusForbidden, "forbidden", "POST", fmt.Sprintf("/t/users/%d/password-reset", adminID(admin)), nil)
}

func TestLeavingOneTenantKeepsTheOther(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	first := e.tenant
	berta, user := signIn(admin, "berta", api.Contributor)
	second := addTenant(e, "Zweitverein", adminID(admin), api.Admin)
	addMember(e, second, user.Id, api.Contributor)
	e.tenant = second
	area := createArea(admin, "Jugend")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Leitung", HolderId: &user.Id})

	e.tenant = first
	setActive(admin, user, false)
	berta.expectError(http.StatusForbidden, "forbidden", "GET", "/t/areas", nil)
	e.tenant = second
	berta.mustDo(http.StatusOK, "GET", "/t/areas", nil, nil)
	if o := listOffices(admin, area.Id)[office.Id]; o.Holder == nil {
		t.Error("office in the other tenant was vacated")
	}

	setActive(admin, user, false)
	berta.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
	e.client().expectError(http.StatusForbidden, "forbidden", "POST", "/api/auth/login",
		api.LoginRequest{Username: user.Username, Password: memberPassword})
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "POST", "/api/auth/login",
		api.LoginRequest{Username: user.Username, Password: "falsch"})
}

func TestLastAdminIsProtectedPerTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", api.Admin)
	second := addTenant(e, "Zweitverein", berta.Id, api.Admin)
	addMember(e, second, adminID(admin), api.Admin)
	e.tenant = second

	setActive(admin, getUser(admin, berta.Id), false)
	admin.expectError(http.StatusConflict, "conflict", "PUT", fmt.Sprintf("/t/users/%d", adminID(admin)), api.UpdateUserRequest{
		Version: 1, DisplayName: "Ada Admin", Admin: notAdmin, Active: true, Departments: []api.Department{}, AreaIds: []int64{},
	})
}

func TestLoginNameMustBeAnEmailAddress(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/users",
		api.CreateUserRequest{Username: "berta", DisplayName: "Berta", Admin: notAdmin, Departments: []api.Department{}, AreaIds: []int64{}})
}

var isAdmin, notAdmin = adminFlag(api.Admin), adminFlag(api.Contributor)

func adminFlag(role api.Role) *bool {
	admin := role == api.Admin
	return &admin
}
