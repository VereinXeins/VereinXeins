package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
)

func listDepartments(c *client) []api.DepartmentInfo {
	c.env.t.Helper()
	var list []api.DepartmentInfo
	c.mustDo(http.StatusOK, "GET", "/t/departments", nil, &list)
	return list
}

func createDepartment(admin *client, name string) api.DepartmentInfo {
	admin.env.t.Helper()
	var d api.DepartmentInfo
	admin.mustDo(http.StatusCreated, "POST", "/t/departments", api.CreateDepartmentRequest{Name: name}, &d)
	return d
}

func departmentUpdate(d api.DepartmentInfo, name string, active bool) api.UpdateDepartmentRequest {
	return api.UpdateDepartmentRequest{Version: d.Version, Name: name, Active: active}
}

func TestDepartmentsAreManagedByAdmins(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	created := createDepartment(admin, "  Festausschuss ")
	if created.Name != "Festausschuss" || created.Standard || !created.Active || created.Key == "" {
		t.Fatalf("unexpected department: %+v", created)
	}
	list := listDepartments(admin)
	if len(list) != 12 || list[0].Key != "board" || !list[0].Standard || list[10].Key != created.Key || list[11].Name != "Verwaltung" {
		t.Fatalf("standard departments come first in their fixed order, then own ones: %+v", list)
	}

	path := "/t/departments/" + created.Key
	var renamed, off, on api.DepartmentInfo
	admin.mustDo(http.StatusOK, "PUT", path, departmentUpdate(created, "Feste", true), &renamed)
	admin.mustDo(http.StatusOK, "PUT", path, departmentUpdate(renamed, "Feste", true), nil)
	admin.mustDo(http.StatusOK, "PUT", path, departmentUpdate(renamed, "Feste", false), &off)
	admin.mustDo(http.StatusOK, "PUT", path, departmentUpdate(off, "Feste", true), &on)
	if renamed.Name != "Feste" || off.Active || !on.Active || on.Version != created.Version+3 {
		t.Fatalf("unexpected states: %+v %+v %+v", renamed, off, on)
	}
	if created, updated := auditCount(e, "department.created"), auditCount(e, "department.updated"); created != 1 || updated != 3 {
		t.Fatalf("%d created and %d updated entries, want 1 and 3", created, updated)
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); !strings.Contains(got, "active:false") || !strings.Contains(got, "active:true") {
		t.Fatalf("change not recorded with before and after: %s", got)
	}

	admin.expectError(http.StatusConflict, "outdated", "PUT", path, departmentUpdate(created, "Anders", true))
	admin.expectError(http.StatusNotFound, "not_found", "PUT", "/t/departments/unbekannt", departmentUpdate(created, "Anders", true))
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/departments", api.CreateDepartmentRequest{Name: "   "})
}

func TestDepartmentsCanBeReadByAllMembers(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	created := createDepartment(admin, "Festausschuss")
	contributor, _ := signIn(admin, "berta", api.Contributor)

	if got := listDepartments(contributor); len(got) != 12 {
		t.Fatalf("contributor sees %d departments", len(got))
	}
	contributor.expectError(http.StatusForbidden, "forbidden", "POST", "/t/departments", api.CreateDepartmentRequest{Name: "Eigenes"})
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/departments/"+created.Key, departmentUpdate(created, "Anders", true))

	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/t/departments", nil)
}

func TestDepartmentsOfOtherTenantsAreOutOfReach(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	created := createDepartment(admin, "Festausschuss")
	stranger, zoe := signIn(admin, "zoe", api.Contributor)
	other := addTenant(e, "Anderer Verein", zoe.Id, api.Admin)

	if got := listDepartmentsOf(stranger, tenantPath(other, "departments")); len(got) != 11 {
		t.Fatalf("the other tenant shows %d departments, want its own 11", len(got))
	}
	stranger.expectError(http.StatusNotFound, "not_found", "PUT", tenantPath(other, "departments/"+created.Key), departmentUpdate(created, "Gekapert", true))

	outsider, _ := signIn(admin, "max", api.Contributor)
	outsider.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(other, "departments"), nil)
	outsider.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(other, "departments"), api.CreateDepartmentRequest{Name: "Fremd"})
}

func listDepartmentsOf(c *client, path string) []api.DepartmentInfo {
	c.env.t.Helper()
	var list []api.DepartmentInfo
	c.mustDo(http.StatusOK, "GET", path, nil, &list)
	return list
}

func TestStandardDepartmentsCannotBeChanged(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	board := listDepartments(admin)[0]

	admin.expectError(http.StatusConflict, "conflict", "PUT", "/t/departments/board", departmentUpdate(board, "Präsidium", true))
	admin.expectError(http.StatusConflict, "conflict", "PUT", "/t/departments/board", departmentUpdate(board, board.Name, false))
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/board", departmentUpdate(board, board.Name, true), nil)
	if n := auditCount(e, "department.updated"); n != 0 {
		t.Fatalf("%d entries for a standard department", n)
	}
}

func TestDepartmentNamesAreUnique(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	first := createDepartment(admin, "Festausschuss")
	second := createDepartment(admin, "Kasse")

	admin.expectError(http.StatusConflict, "conflict", "POST", "/t/departments", api.CreateDepartmentRequest{Name: "festAUSSCHUSS"})
	admin.expectError(http.StatusConflict, "conflict", "POST", "/t/departments", api.CreateDepartmentRequest{Name: "vorstand"})
	admin.expectError(http.StatusConflict, "conflict", "PUT", "/t/departments/"+second.Key, departmentUpdate(second, "Festausschuss", true))
	admin.mustDo(http.StatusOK, "PUT", "/t/departments/"+first.Key, departmentUpdate(first, "FESTAUSSCHUSS", true), nil)

	var created, refused atomic.Int32
	var wg sync.WaitGroup
	for range 6 {
		wg.Go(func() {
			switch admin.do("POST", "/t/departments", api.CreateDepartmentRequest{Name: "Gleichzeitig"}, nil) {
			case http.StatusCreated:
				created.Add(1)
			case http.StatusConflict:
				refused.Add(1)
			}
		})
	}
	wg.Wait()
	if created.Load() != 1 || refused.Load() != 5 {
		t.Fatalf("%d created and %d refused, want 1 and 5", created.Load(), refused.Load())
	}
}

func ownDepartments(c *client) []api.Department {
	c.env.t.Helper()
	var me api.Me
	c.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	return me.Tenants[0].Departments
}

func TestCustomDepartmentsCanBeAssigned(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	feste := createDepartment(admin, "Festausschuss")
	berta, user := signIn(admin, "berta", api.Contributor)

	var changed api.User
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", user.Id), withDepartments(user, feste.Key, "youth", "board"), &changed)
	want := []api.Department{"board", "youth", feste.Key}
	if !slices.Equal(changed.Departments, want) || !slices.Equal(getUser(admin, user.Id).Departments, want) {
		t.Fatalf("departments = %v, want standard ones first: %v", changed.Departments, want)
	}
	if got := ownDepartments(berta); !slices.Equal(got, want) {
		t.Fatalf("own departments = %v, want %v", got, want)
	}

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "carl@example.org", DisplayName: "Carl", Role: api.Contributor, Departments: []api.Department{feste.Key}, AreaIds: []int64{},
	}, &created)
	if !slices.Equal(created.User.Departments, []api.Department{feste.Key}) {
		t.Fatalf("new account has %v", created.User.Departments)
	}
}

func TestUnknownDepartmentsAreRejected(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, user := signIn(admin, "berta", api.Contributor)
	other := addTenant(e, "Anderer Verein", adminID(admin), api.Admin)
	var foreign api.DepartmentInfo
	admin.mustDo(http.StatusCreated, "POST", tenantPath(other, "departments"), api.CreateDepartmentRequest{Name: "Fremdes Ressort"}, &foreign)

	path := fmt.Sprintf("/t/users/%d", user.Id)
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, withDepartments(user, "treasurer"))
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, withDepartments(user, foreign.Key))
	admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/users", api.CreateUserRequest{
		Username: "carl@example.org", DisplayName: "Carl", Role: api.Contributor, Departments: []api.Department{foreign.Key}, AreaIds: []int64{},
	})
}

func TestInactiveDepartmentsDoNotCount(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	feste := createDepartment(admin, "Festausschuss")
	berta, user := signIn(admin, "berta", api.Contributor)
	path := fmt.Sprintf("/t/users/%d", user.Id)
	admin.mustDo(http.StatusOK, "PUT", path, withDepartments(user, feste.Key), &user)
	berta.mustDo(http.StatusOK, "GET", "/t/members", nil, nil)

	admin.mustDo(http.StatusOK, "PUT", "/t/departments/"+feste.Key, departmentUpdate(feste, feste.Name, false), nil)
	if got := ownDepartments(berta); len(got) != 0 {
		t.Fatalf("an inactive department still counts: %v", got)
	}
	berta.expectError(http.StatusForbidden, "forbidden", "GET", "/t/members", nil)

	keep := withDepartments(user, feste.Key)
	keep.DisplayName = "Berta Beispiel"
	var kept api.User
	admin.mustDo(http.StatusOK, "PUT", path, keep, &kept)
	if !slices.Equal(kept.Departments, []api.Department{feste.Key}) {
		t.Fatalf("the assignment was lost: %v", kept.Departments)
	}

	_, zoe := signIn(admin, "zoe", api.Contributor)
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", fmt.Sprintf("/t/users/%d", zoe.Id), withDepartments(zoe, feste.Key))
}

func TestSurveysRunForCustomDepartments(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	createMemberWithEmail(admin, "Mia", "mia@example.org", "passive")
	feste := createDepartment(admin, "Festausschuss")
	sven := signInWith(admin, "sven", feste.Key)

	survey := createSurvey(sven, surveyInput("Sommerfest", feste.Key))
	sven.mustDo(http.StatusOK, "POST", surveyPath(survey, "/start"), startIn(t, 1, 14), &survey)
	if survey.Department != feste.Key || survey.Status != api.SurveyStatusRunning {
		t.Fatalf("unexpected survey: %+v", survey)
	}

	other := signInWith(admin, "olga", "sports")
	other.expectError(http.StatusForbidden, "forbidden", "POST", "/t/surveys", surveyInput("Fremd", feste.Key))
	sven.expectError(http.StatusForbidden, "forbidden", "POST", "/t/surveys", surveyInput("Unbekannt", "treasurer"))
}

func TestSurveysOfInactiveDepartmentsCannotStart(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchSurveys(admin, true)
	createMemberWithEmail(admin, "Mia", "mia@example.org", "passive")
	feste := createDepartment(admin, "Festausschuss")
	sven := signInWith(admin, "sven", feste.Key)
	draft := createSurvey(sven, surveyInput("Sommerfest", feste.Key))
	running := createSurvey(sven, surveyInput("Helferabfrage", feste.Key))
	sven.mustDo(http.StatusOK, "POST", surveyPath(running, "/start"), startIn(t, 1, 14), &running)
	var d api.SurveyDistribution
	sven.mustDo(http.StatusOK, "GET", surveyPath(running, "/distribution"), nil, &d)

	admin.mustDo(http.StatusOK, "PUT", "/t/departments/"+feste.Key, departmentUpdate(feste, feste.Name, false), nil)

	sven.expectError(http.StatusForbidden, "forbidden", "POST", surveyPath(draft, "/start"), startIn(t, 1, 14))
	sven.mustDo(http.StatusOK, "GET", surveyPath(draft, ""), nil, nil)
	option := api.SurveyValue{QuestionId: running.Items[0].Id, OptionIds: &[]uuid.UUID{(*running.Items[0].Options)[0].Id}}
	e.client().mustDo(http.StatusNoContent, "POST", publicPath(e.tenant, "/response"), answer(*d.Token, "Mia Fantasie", "mia@example.org", option), nil)
}

func TestOwnDepartmentsTakeNoPartInProcesses(t *testing.T) {
	e := newProcessEnv(t)
	startRun(e.eva)
	feste := createDepartment(e.admin, "Festausschuss")
	fritz := signInWith(e.admin, "fritz", feste.Key)

	if runs := listRuns(fritz, ""); len(runs) != 0 {
		t.Fatalf("someone with only an own department sees %d runs", len(runs))
	}
	fritz.expectError(http.StatusForbidden, "forbidden", "POST", "/t/process-runs", startRequest("Ausflug"))
}

// A release from before departments were data may still run after the migration, for example when a deployment fails.
func TestStartRepairsWhatThePreviousReleaseLeftBehind(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", api.Contributor)
	giveDepartments(admin, berta.Id, "youth")
	late := uuid.New()
	e.exec(`INSERT INTO tenants (id, name, kind) VALUES ('` + late.String() + `', 'Spät angelegt', 'club')`)
	e.exec(`UPDATE memberships SET departments = '{board,finance}' WHERE user_id = ` + fmt.Sprint(berta.Id))

	if err := departments.Reconcile(t.Context(), e.app, catalog(t)); err != nil {
		t.Fatal(err)
	}
	if got := standardDepartments(e, late); !slices.Equal(got, standardDepartmentNames) {
		t.Fatalf("the tenant of the previous release has %v", got)
	}
	if got := getUser(admin, berta.Id).Departments; !slices.Equal(got, []api.Department{"board", "finance"}) {
		t.Fatalf("the change of the previous release is lost: %v", got)
	}

	if err := departments.Reconcile(t.Context(), e.app, catalog(t)); err != nil {
		t.Fatal(err)
	}
	if got := standardDepartments(e, e.tenant); !slices.Equal(got, standardDepartmentNames) {
		t.Fatalf("repairing twice changed the departments: %v", got)
	}
}

func TestDatabaseRejectsDepartmentsOfOtherTenants(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	other := addTenant(e, "Anderer Verein", adminID(admin), api.Admin)
	foreign := createDepartmentIn(admin, other, "Fremdes Ressort")

	_, err := e.owner.Exec(t.Context(), `INSERT INTO membership_departments (tenant_id, user_id, department_key) VALUES ($1, $2, $3)`, e.tenant, adminID(admin), foreign.Key)
	if err == nil {
		t.Fatal("an account got a department of another tenant")
	}
}

func createDepartmentIn(admin *client, tenant uuid.UUID, name string) api.DepartmentInfo {
	admin.env.t.Helper()
	var d api.DepartmentInfo
	admin.mustDo(http.StatusCreated, "POST", tenantPath(tenant, "departments"), api.CreateDepartmentRequest{Name: name}, &d)
	return d
}

func TestNewDepartmentsStartWithCollaboration(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	created := createDepartment(admin, "Festausschuss")
	if got := permissionsOf(e, e.tenant, created.Key); !slices.Equal(got, collaboration) {
		t.Fatalf("a new department has %v", got)
	}
	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if got := fmt.Sprint(page.Entries[0].Details); page.Entries[0].Action != "department.created" || !strings.Contains(got, "members.read") {
		t.Fatalf("the permissions are not recorded: %s", got)
	}
}
