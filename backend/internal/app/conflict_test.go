package app_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func TestOutdatedEditIsRejected(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "Jugend")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse"})
	user := createUser(admin, "berta")

	for _, tc := range []struct {
		path  string
		input func(version int64, name string) any
		first int64
	}{
		{fmt.Sprintf("/t/areas/%d", area.Id), func(v int64, name string) any {
			return api.UpdateAreaRequest{Version: v, Name: name, Active: true}
		}, area.Version},
		{fmt.Sprintf("/t/offices/%d", office.Id), func(v int64, name string) any {
			return api.UpdateOfficeRequest{Version: v, Name: name}
		}, office.Version},
		{fmt.Sprintf("/t/users/%d", user.Id), func(v int64, name string) any {
			return api.UpdateUserRequest{Version: v, DisplayName: name, Role: api.Contributor, Active: true, Departments: []api.Department{}, AreaIds: []int64{}}
		}, user.Version},
	} {
		var changed struct{ Version int64 }
		admin.mustDo(http.StatusOK, "PUT", tc.path, tc.input(tc.first, "Neu"), &changed)
		admin.expectError(http.StatusConflict, "outdated", "PUT", tc.path, tc.input(tc.first, "Anders"))

		// Repeating a request whose answer got lost overwrites nothing.
		admin.mustDo(http.StatusOK, "PUT", tc.path, tc.input(tc.first, "Neu"), nil)
		admin.mustDo(http.StatusOK, "PUT", tc.path, tc.input(changed.Version, "Anders"), nil)
	}
}

func TestSideEffectsMakeOpenEditsOutdated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "Jugend")
	user := createUser(admin, "berta")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse", HolderId: &user.Id})

	setActive(admin, user, false)
	admin.expectError(http.StatusConflict, "outdated", "PUT", fmt.Sprintf("/t/offices/%d", office.Id),
		api.UpdateOfficeRequest{Version: office.Version, Name: "Kassenwart"})
}

func TestRenamingAnAccountMakesEditsInOtherTenantsOutdated(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	user := createUser(operator, "berta")
	other := addTenant(e, "Zweitverein", adminID(operator), api.Admin)
	addMember(e, other, user.Id, api.Contributor)
	rename := func(name string) api.UpdateUserRequest {
		return api.UpdateUserRequest{Version: 1, DisplayName: name, Role: api.Contributor, Active: true, Departments: []api.Department{}, AreaIds: []int64{}}
	}

	operator.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", user.Id), rename("Berta Neu"), nil)
	operator.expectError(http.StatusConflict, "outdated", "PUT", tenantPath(other, fmt.Sprintf("users/%d", user.Id)), rename("berta"))
}
