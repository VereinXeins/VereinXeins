package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
)

var (
	collaboration  = []string{"members.read", "surveys.create", "tasks.create", "tasks.read"}
	administration = []string{"areas.manage", "audit.read", "channels.manage", "mailbox.manage", "members.manage", "members.read", "tasks.manage", "tasks.read"}
)

func catalog(t *testing.T) access.Catalog {
	t.Helper()
	c, err := app.Catalog()
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func (e *env) strings(sql string, args ...any) []string {
	e.t.Helper()
	rows, err := e.owner.Query(e.t.Context(), sql, args...)
	if err != nil {
		e.t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		e.t.Fatal(err)
	}
	return out
}

func permissionsOf(e *env, tenant uuid.UUID, department string) []string {
	return e.strings(`SELECT permission FROM department_permissions WHERE tenant_id = $1 AND department_key = $2 ORDER BY 1`, tenant, department)
}

func departmentKeys(e *env, tenant uuid.UUID, name string) []string {
	return e.strings(`SELECT key FROM departments WHERE tenant_id = $1 AND name = $2 AND NOT standard`, tenant, name)
}

func departmentsOf(e *env, tenant uuid.UUID, userID int64) []string {
	return e.strings(`SELECT department_key FROM membership_departments WHERE tenant_id = $1 AND user_id = $2 ORDER BY 1`, tenant, userID)
}

func expectStandard(t *testing.T, e *env, tenant uuid.UUID) {
	t.Helper()
	c := catalog(t)
	for _, d := range access.StandardDepartments() {
		if got, want := permissionsOf(e, tenant, string(d)), c.StandardOf(d); !slices.Equal(got, want) {
			t.Errorf("%s has %v, want %v", d, got, want)
		}
	}
}

// expectAdministration returns the key of the department for admins.
func expectAdministration(t *testing.T, e *env, tenant uuid.UUID, name string, admins ...int64) string {
	t.Helper()
	keys := departmentKeys(e, tenant, name)
	if len(keys) != 1 {
		t.Fatalf("departments called %q: %v", name, keys)
	}
	if got := permissionsOf(e, tenant, keys[0]); !slices.Equal(got, administration) {
		t.Errorf("%q has %v", name, got)
	}
	for _, id := range admins {
		if !slices.Contains(departmentsOf(e, tenant, id), keys[0]) {
			t.Errorf("admin %d is not in %q", id, name)
		}
		if n := e.strings(`SELECT 'x' FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND $3 = ANY (departments)`, tenant, id, keys[0]); len(n) != 1 {
			t.Errorf("the column for the previous release does not name %q for admin %d", name, id)
		}
	}
	return keys[0]
}

func TestCatalogMatchesTheDecision(t *testing.T) {
	c := catalog(t)
	all := []string{"areas.manage", "audit.read", "channels.manage", "mailbox.manage", "members.manage", "members.read", "surveys.create", "tasks.create", "tasks.manage", "tasks.read"}
	if got := c.Keys(); !slices.Equal(got, all) {
		t.Fatalf("catalogue = %v", got)
	}
	want := map[access.Department][]string{
		access.DepartmentBoard:           {"areas.manage", "audit.read", "channels.manage", "members.manage", "members.read", "surveys.create", "tasks.create", "tasks.manage", "tasks.read"},
		access.DepartmentMembership:      {"members.manage", "members.read", "surveys.create", "tasks.create", "tasks.read"},
		access.DepartmentPublicRelations: {"channels.manage", "members.read", "surveys.create", "tasks.create", "tasks.read"},
	}
	for _, d := range access.StandardDepartments() {
		w, special := want[d]
		if !special {
			w = collaboration
		}
		if got := c.StandardOf(d); !slices.Equal(got, w) {
			t.Errorf("%s = %v, want %v", d, got, w)
		}
	}
	if got := c.Administration(); !slices.Equal(got, administration) {
		t.Errorf("administration = %v", got)
	}
	if got := c.Collaboration(); !slices.Equal(got, collaboration) {
		t.Errorf("collaboration = %v", got)
	}
	for _, p := range c {
		if p.Description == "" || p.Group == "" {
			t.Errorf("%s lacks a description or a group", p.Key)
		}
	}
}

func TestNewTenantsGetTheStandardPermissions(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	expectStandard(t, e, e.tenant)
	expectAdministration(t, e, e.tenant, "Verwaltung", adminID(admin))

	var created api.CreatedTenant
	admin.mustDo(http.StatusCreated, "POST", "/api/platform/tenants", api.CreateTenantRequest{
		Name: "Zweitverein", Kind: api.Club, AdminUsername: "zoe@example.org", AdminDisplayName: "Zoe",
	}, &created)
	expectStandard(t, e, created.Tenant.Id)
	expectAdministration(t, e, created.Tenant.Id, "Verwaltung", created.Admin.User.Id)
	if n := e.strings(`SELECT 'x' FROM tenants WHERE permissions_seeded`); len(n) != 2 {
		t.Fatalf("%d tenants are marked as equipped", len(n))
	}
}

// asBeforePermissions puts the database back to the release before permissions, without what this release added.
func asBeforePermissions(t *testing.T, e *env) {
	t.Helper()
	if err := database.MigrateTo(e.owner.Config().ConnString(), 27); err != nil {
		t.Fatal(err)
	}
	e.exec(`DELETE FROM membership_departments`)
	e.exec(`DELETE FROM departments WHERE NOT standard`)
	e.exec(`UPDATE memberships SET departments = '{}'`)
}

func tenantAsBefore(e *env, name string) uuid.UUID {
	id := uuid.New()
	e.exec(fmt.Sprintf(`INSERT INTO tenants (id, name, kind) VALUES ('%s', '%s', 'club')`, id, name))
	e.exec(fmt.Sprintf(`INSERT INTO departments (tenant_id, key, name, standard)
		SELECT '%s', key, name, true FROM departments WHERE standard AND tenant_id = '%s'`, id, e.tenant))
	return id
}

func TestMigrationGivesEveryTenantTheStandard(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, youth := signIn(admin, "jugend", api.Contributor)
	_, bare := signIn(admin, "ohne", api.Contributor)
	_, resting := signIn(admin, "ruhend", api.Contributor)
	adminID := adminID(admin)
	asBeforePermissions(t, e)

	own := fmt.Sprintf(`INSERT INTO departments (tenant_id, key, name, active) VALUES ('%s', '%%s', '%%s', %%t)`, e.tenant)
	e.exec(fmt.Sprintf(own, "own-active", "Festausschuss", true))
	e.exec(fmt.Sprintf(own, "own-resting", "Ruhend", false))
	assign := func(userID int64, key string) {
		e.exec(fmt.Sprintf(`INSERT INTO membership_departments (tenant_id, user_id, department_key) VALUES ('%s', %d, '%s')`, e.tenant, userID, key))
		e.exec(fmt.Sprintf(`UPDATE memberships SET departments = '{%s}' WHERE user_id = %d`, key, userID))
	}
	assign(youth.Id, "youth")
	assign(resting.Id, "own-resting")

	onlyAdmins := tenantAsBefore(e, "Nur Admins")
	e.exec(fmt.Sprintf(`INSERT INTO memberships (tenant_id, user_id, role, active) VALUES ('%s', %d, 'admin', false)`, onlyAdmins, adminID))
	taken := tenantAsBefore(e, "Name vergeben")
	e.exec(fmt.Sprintf(`INSERT INTO departments (tenant_id, key, name) VALUES ('%s', 'taken', 'verwaltung')`, taken))
	e.exec(fmt.Sprintf(`INSERT INTO memberships (tenant_id, user_id, role) VALUES ('%s', %d, 'admin')`, taken, adminID))

	if err := database.MigrateTo(e.owner.Config().ConnString(), 28); err != nil {
		t.Fatal(err)
	}

	for _, tenant := range []uuid.UUID{e.tenant, onlyAdmins, taken} {
		expectStandard(t, e, tenant)
	}
	expectAdministration(t, e, e.tenant, "Verwaltung", adminID)
	expectAdministration(t, e, onlyAdmins, "Verwaltung", adminID)
	expectAdministration(t, e, taken, "Verwaltung 2", adminID)

	staff := departmentKeys(e, e.tenant, "Mitarbeit")
	if len(staff) != 1 {
		t.Fatalf("departments for people without one: %v", staff)
	}
	if got := permissionsOf(e, e.tenant, staff[0]); !slices.Equal(got, []string{"tasks.create", "tasks.read"}) {
		t.Errorf("Mitarbeit has %v", got)
	}
	if got := departmentsOf(e, e.tenant, bare.Id); !slices.Equal(got, staff) {
		t.Errorf("the account without a department is in %v", got)
	}
	if got := departmentsOf(e, e.tenant, resting.Id); !slices.Contains(got, staff[0]) || len(got) != 2 {
		t.Errorf("the account with only a resting department is in %v", got)
	}
	if got := departmentsOf(e, e.tenant, youth.Id); !slices.Equal(got, []string{"youth"}) {
		t.Errorf("the account with a department is in %v", got)
	}
	if got := permissionsOf(e, e.tenant, "own-active"); !slices.Equal(got, collaboration) {
		t.Errorf("the own department has %v", got)
	}
	if got := permissionsOf(e, taken, "taken"); !slices.Equal(got, collaboration) {
		t.Errorf("the department with the taken name has %v", got)
	}
	for _, tenant := range []uuid.UUID{onlyAdmins, taken} {
		if got := departmentKeys(e, tenant, "Mitarbeit"); len(got) != 0 {
			t.Errorf("a tenant without such accounts got Mitarbeit")
		}
	}
	if n := e.strings(`SELECT 'x' FROM tenants WHERE NOT permissions_seeded`); len(n) != 0 {
		t.Errorf("%d tenants are not marked as equipped", len(n))
	}
	mismatch := e.strings(`SELECT m.user_id::text FROM memberships m
		WHERE (SELECT coalesce(array_agg(md.department_key ORDER BY md.department_key), '{}') FROM membership_departments md WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id)
		   <> (SELECT coalesce(array_agg(d ORDER BY d), '{}') FROM unnest(m.departments) d)`)
	if len(mismatch) != 0 {
		t.Errorf("the column for the previous release differs for accounts %v", mismatch)
	}
}

func TestStartKeepsTheTransition(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, bare := signIn(admin, "ohne", api.Contributor)
	adminID := adminID(admin)
	asBeforePermissions(t, e)
	if err := database.MigrateTo(e.owner.Config().ConnString(), 28); err != nil {
		t.Fatal(err)
	}
	before := e.strings(`SELECT tenant_id::text || user_id || department_key FROM membership_departments ORDER BY 1`)
	rights := e.strings(`SELECT department_key || permission FROM department_permissions ORDER BY 1`)
	if len(before) != 2 {
		t.Fatalf("assignments after the migration: %v", before)
	}

	if err := departments.Reconcile(t.Context(), e.app, catalog(t)); err != nil {
		t.Fatal(err)
	}
	if got := e.strings(`SELECT tenant_id::text || user_id || department_key FROM membership_departments ORDER BY 1`); !slices.Equal(got, before) {
		t.Errorf("the start changed the assignments of %d and %d: %v", adminID, bare.Id, got)
	}
	if got := e.strings(`SELECT department_key || permission FROM department_permissions ORDER BY 1`); !slices.Equal(got, rights) {
		t.Errorf("the start changed permissions")
	}
}

func TestStartEquipsTenantsOfThePreviousRelease(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	late := tenantAsBefore(e, "Spät angelegt")
	e.exec(fmt.Sprintf(`INSERT INTO memberships (tenant_id, user_id, role) VALUES ('%s', %d, 'admin')`, late, adminID(admin)))

	if err := departments.Reconcile(t.Context(), e.app, catalog(t)); err != nil {
		t.Fatal(err)
	}
	expectStandard(t, e, late)
	expectAdministration(t, e, late, "Verwaltung", adminID(admin))

	e.exec(fmt.Sprintf(`DELETE FROM department_permissions WHERE tenant_id = '%s' AND department_key = 'board' AND permission = 'audit.read'`, late))
	if err := departments.Reconcile(t.Context(), e.app, catalog(t)); err != nil {
		t.Fatal(err)
	}
	if slices.Contains(permissionsOf(e, late, "board"), "audit.read") {
		t.Error("the second start gave back a permission the tenant had removed")
	}
	expectAdministration(t, e, late, "Verwaltung", adminID(admin))
}

func TestMeListsGrants(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	member, berta := signIn(admin, "berta", api.Contributor)
	resting := createDepartment(admin, "Ruhend")
	giveDepartments(admin, berta.Id, "youth", resting.Key)
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/"+resting.Key, departmentUpdate(resting, resting.Name, false), nil)

	var me api.Me
	member.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	grants := me.Tenants[0].Grants
	if len(grants) != 1 || grants[0].Department != "youth" || !slices.Equal(grants[0].Permissions, collaboration) {
		t.Fatalf("grants = %+v", grants)
	}
}

func TestDatabaseRejectsPermissionsForDepartmentsOfOtherTenants(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	other := addTenant(e, "Anderer Verein", adminID(admin), api.Admin)
	foreign := createDepartmentIn(admin, other, "Fremdes Ressort")

	_, err := e.owner.Exec(t.Context(), `INSERT INTO department_permissions (tenant_id, department_key, permission) VALUES ($1, $2, 'audit.read')`, e.tenant, foreign.Key)
	if err == nil {
		t.Fatal("a department of another tenant got a permission here")
	}
}
