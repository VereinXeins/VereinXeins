package app_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func newTenant(name, admin string) api.CreateTenantRequest {
	return api.CreateTenantRequest{Name: name, Kind: api.District, AdminUsername: admin, AdminDisplayName: "Neue Leitung"}
}

func TestOperatorCreatesTenantWithNewAdmin(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)

	var created api.CreatedTenant
	operator.mustDo(http.StatusCreated, "POST", "/api/platform/tenants", newTenant("Bezirk Nord", "leitung@example.org"), &created)
	if created.Admin.TemporaryPassword == nil || created.Tenant.Members != 1 || created.Tenant.Kind != api.District {
		t.Fatalf("unexpected result: %+v", created)
	}
	operator.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(created.Tenant.Id, "areas"), nil)
	operator.expectError(http.StatusConflict, "conflict", "POST", "/api/platform/tenants", newTenant("bezirk nord", "andere@example.org"))
	operator.expectError(http.StatusBadRequest, "invalid", "POST", "/api/platform/tenants", newTenant("Bezirk Süd", "keine-adresse"))

	leader := e.client()
	leader.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "leitung@example.org", Password: *created.Admin.TemporaryPassword}, nil)
	leader.mustDo(http.StatusNoContent, "PUT", "/api/auth/password",
		api.ChangePasswordRequest{CurrentPassword: *created.Admin.TemporaryPassword, NewPassword: memberPassword}, nil)
	leader.mustDo(http.StatusCreated, "POST", tenantPath(created.Tenant.Id, "areas"), api.AreaInput{Name: "Spielbetrieb"}, nil)

	var tenants []api.ManagedTenant
	operator.mustDo(http.StatusOK, "GET", "/api/platform/tenants", nil, &tenants)
	if len(tenants) != 2 {
		t.Errorf("a rejected tenant was kept: %+v", tenants)
	}
}

func TestPlatformIsForOperatorsOnly(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, _ := signIn(admin, "berta", api.Admin)

	for _, r := range []struct {
		method, path string
		body         any
	}{
		{"GET", "/api/platform/tenants", nil},
		{"POST", "/api/platform/tenants", newTenant("X", "x@example.org")},
		{"PUT", "/api/platform/tenants/" + e.tenant.String(), api.UpdateTenantRequest{Name: "X", Kind: api.Club, Active: false}},
		{"GET", modulePath(e.tenant, ""), nil},
		{"PUT", modulePath(e.tenant, "/surveys"), api.UpdateModuleRequest{Enabled: true}},
		{"POST", "/api/platform/password-reset", api.ResetAccountPasswordRequest{Username: "admin@example.org"}},
		{"GET", "/api/platform/audit", nil},
	} {
		berta.expectError(http.StatusForbidden, "forbidden", r.method, r.path, r.body)
		e.client().expectError(http.StatusUnauthorized, "unauthenticated", r.method, r.path, r.body)
	}
}

func TestLockedTenantIsInaccessibleUntilUnlocked(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	createArea(operator, "Jugend")
	berta, _ := signIn(operator, "berta", api.Contributor)
	path := "/api/platform/tenants/" + e.tenant.String()
	lock := api.UpdateTenantRequest{Version: 1, Name: "TTV Musterhausen", Kind: api.Club, Active: false}

	operator.mustDo(http.StatusOK, "PUT", path, lock, nil)
	operator.expectError(http.StatusForbidden, "forbidden", "GET", "/t/areas", nil)
	berta.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)

	operator.expectError(http.StatusConflict, "outdated", "PUT", path, api.UpdateTenantRequest{Version: lock.Version, Name: "Neu", Kind: api.Club, Active: true})
	lock.Version++
	lock.Active = true
	operator.mustDo(http.StatusOK, "PUT", path, lock, nil)
	operator.mustDo(http.StatusOK, "PUT", path, lock, nil)
	if len(listAreas(operator)) != 1 {
		t.Error("data is missing after unlocking")
	}
	if n := auditCount(e, "tenant.updated"); n != 2 {
		t.Errorf("%d changes recorded, want 2", n)
	}
	operator.expectError(http.StatusNotFound, "not_found", "PUT", "/api/platform/tenants/"+uuid.NewString(), lock)
}

func TestOperatorResetsPasswordOfSharedAccount(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	berta, user := signIn(operator, "berta", api.Contributor)
	addTenant(e, "Zweitverein", user.Id, api.Admin)

	var reset api.AccountPassword
	operator.mustDo(http.StatusOK, "POST", "/api/platform/password-reset", api.ResetAccountPasswordRequest{Username: "Berta@example.org"}, &reset)
	berta.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
	e.client().mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: reset.Username, Password: reset.TemporaryPassword}, nil)

	operator.expectError(http.StatusBadRequest, "invalid", "POST", "/api/platform/password-reset", api.ResetAccountPasswordRequest{Username: "admin@example.org"})
	operator.expectError(http.StatusNotFound, "not_found", "POST", "/api/platform/password-reset", api.ResetAccountPasswordRequest{Username: "niemand@example.org"})
}

func TestPlatformEventsStayOutOfTheTenantLog(t *testing.T) {
	e := newEnv(t)
	operator := setupAdmin(t, e)
	operator.mustDo(http.StatusCreated, "POST", "/api/platform/tenants", newTenant("Bezirk Nord", "admin@example.org"), nil)

	var page api.AuditPage
	operator.mustDo(http.StatusOK, "GET", "/api/platform/audit", nil, &page)
	if len(page.Entries) != 1 || page.Entries[0].Action != "tenant.created" {
		t.Errorf("unexpected platform log: %+v", page.Entries)
	}
	operator.mustDo(http.StatusOK, "GET", "/t/audit", nil, &page)
	for _, entry := range page.Entries {
		if entry.EntityType == "tenant" {
			t.Errorf("platform event in the tenant log: %+v", entry)
		}
	}
}

func TestOverviewListsOwnOffices(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "Jugend")
	berta, user := signIn(admin, "berta", api.Contributor)
	createOffice(admin, area.Id, api.OfficeInput{Name: "Leitung", HolderId: &user.Id})
	createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse", DeputyId: &user.Id})
	createOffice(admin, area.Id, api.OfficeInput{Name: "Presse"})

	var overview []api.TenantOverview
	berta.mustDo(http.StatusOK, "GET", "/api/overview", nil, &overview)
	offices := overview[0].Offices
	if len(offices) != 2 || !offices[0].Deputy || offices[1].Deputy || offices[1].Name != "Leitung" || offices[1].AreaName != "Jugend" {
		t.Errorf("unexpected offices: %+v", offices)
	}
}
