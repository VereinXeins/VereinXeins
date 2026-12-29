package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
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
	if len(list) != 11 || list[0].Key != "board" || !list[0].Standard || list[10].Key != created.Key {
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

	if got := listDepartments(contributor); len(got) != 11 {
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

	if got := listDepartmentsOf(stranger, tenantPath(other, "departments")); len(got) != 10 {
		t.Fatalf("the other tenant shows %d departments, want its own 10", len(got))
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
