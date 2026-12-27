package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func withDepartments(u api.User, departments ...api.Department) api.UpdateUserRequest {
	return api.UpdateUserRequest{
		Version: u.Version, DisplayName: u.DisplayName, Role: u.Role, Active: u.Active, Departments: departments, AreaIds: u.AreaIds,
	}
}

func TestDepartmentsAreAssignedAndRecorded(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "berta@example.org", DisplayName: "Berta", Role: api.Contributor,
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
	contributor, berta := signIn(admin, "berta", api.Contributor)
	path := fmt.Sprintf("/t/users/%d", berta.Id)
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", path, withDepartments(berta, "board"))

	other := addTenant(e, "Anderer Verein", adminID(admin), api.Admin)
	foreign := tenantPath(other, fmt.Sprintf("users/%d", berta.Id))
	admin.expectError(http.StatusNotFound, "not_found", "PUT", foreign, withDepartments(berta, "board"))
	contributor.expectError(http.StatusForbidden, "forbidden", "PUT", foreign, withDepartments(berta, "board"))
}

func TestDepartmentsBelongToOneTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	_, berta := signIn(admin, "berta", api.Contributor)
	other := addTenant(e, "Anderer Verein", adminID(admin), api.Admin)
	addMember(e, other, berta.Id, api.Contributor)

	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", berta.Id), withDepartments(berta, "board"), nil)

	var users []api.User
	admin.mustDo(http.StatusOK, "GET", tenantPath(other, "users"), nil, &users)
	for _, u := range users {
		if len(u.Departments) != 0 {
			t.Errorf("departments leaked into another tenant: %+v", u)
		}
	}
}
