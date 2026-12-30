package app_test

import (
	"context"
	"net/http"
	"os"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func setupOf(c *client, tenant uuid.UUID) *api.TenantSetup {
	c.env.t.Helper()
	var me api.Me
	c.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	i := slices.IndexFunc(me.Tenants, func(t api.Tenant) bool { return t.Id == tenant })
	if i < 0 {
		c.env.t.Fatalf("not a member of %s", tenant)
	}
	return me.Tenants[i].Setup
}

func setupInput(version int64, finished bool, skipped ...api.SetupStep) api.TenantSetup {
	return api.TenantSetup{Version: version, Finished: finished, SkippedSteps: append([]api.SetupStep{}, skipped...)}
}

func TestSetupOfANewTenantIsRememberedAndRecorded(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	if s := setupOf(admin, e.tenant); s == nil || s.Finished || len(s.SkippedSteps) != 0 {
		t.Fatalf("a new tenant must start with an open setup: %+v", s)
	}

	var saved api.TenantSetup
	admin.mustDo(http.StatusOK, "PUT", "/t/setup", setupInput(1, false, api.SetupStepPeople, api.SetupStepAreas), &saved)
	if current := setupOf(admin, e.tenant); saved.Version != 2 || current.Version != 2 || !slices.Equal(saved.SkippedSteps, current.SkippedSteps) || len(current.SkippedSteps) != 2 {
		t.Errorf("skipped steps were not saved: %+v, %+v", saved, current)
	}

	admin.mustDo(http.StatusOK, "PUT", "/t/setup", setupInput(1, false, api.SetupStepAreas, api.SetupStepPeople), &saved)
	if saved.Version != 2 || auditCount(e, "setup.updated") != 1 {
		t.Errorf("unchanged input must not count as a change: %+v", saved)
	}
	admin.expectError(http.StatusConflict, "outdated", "PUT", "/t/setup", setupInput(1, true))
	admin.mustDo(http.StatusOK, "PUT", "/t/setup", setupInput(2, true, api.SetupStepPeople, api.SetupStepChannels), nil)
	if s := setupOf(admin, e.tenant); !s.Finished || s.Version != 3 || len(s.SkippedSteps) != 2 {
		t.Errorf("setup is not finished: %+v", s)
	}

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit", nil, &page)
	if page.Entries[0].Summary != "Ersteinrichtung abgeschlossen" {
		t.Errorf("unexpected audit entry: %+v", page.Entries[0])
	}
}

func TestSetupStepForPermissionsCanBeSkipped(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	all := []api.SetupStep{api.SetupStepAreas, api.SetupStepPeople, api.SetupStepMembers, api.SetupStepChannels, api.SetupStepPermissions}
	var saved api.TenantSetup
	admin.mustDo(http.StatusOK, "PUT", "/t/setup", setupInput(1, false, all...), &saved)
	if s := setupOf(admin, e.tenant); len(s.SkippedSteps) != 5 || !slices.Contains(s.SkippedSteps, api.SetupStepPermissions) {
		t.Fatalf("skipped steps = %v", s.SkippedSteps)
	}
}

func TestSetupInputIsValidated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/setup", setupInput(1, false, "finance"))
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/setup", setupInput(1, false, api.SetupStepAreas, api.SetupStepAreas))
}

func TestSetupIsForAdminsOfTheTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, _ := signIn(admin, "berta", notAdmin)
	if s := setupOf(berta, e.tenant); s != nil {
		t.Errorf("contributors must not get the setup: %+v", s)
	}
	berta.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/setup", setupInput(1, true))

	carl, _ := signIn(admin, "carl", isAdmin)
	foreign := addTenant(e, "Fremd", adminID(admin), isAdmin)
	for _, tenant := range []uuid.UUID{foreign, uuid.New()} {
		carl.expectError(http.StatusForbidden, "forbidden", "PUT", tenantPath(tenant, "setup"), setupInput(1, true))
	}
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "PUT", "/t/setup", setupInput(1, true))

	carl.mustDo(http.StatusOK, "PUT", "/t/setup", setupInput(1, true), nil)
	if s := setupOf(admin, foreign); s.Finished {
		t.Error("the setup of another tenant was finished")
	}
}

func TestMigrationFinishesTheSetupOfTenantsWithData(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	withArea := e.tenant
	createArea(admin, "Jugend")
	withMember := addTenant(e, "Mit Mitglied", adminID(admin), isAdmin)
	e.tenant = withMember
	createMember(admin, "Mia")
	withAccounts := addTenant(e, "Mit Konten", adminID(admin), isAdmin)
	e.tenant = withArea
	addMember(e, withAccounts, createUser(admin, "zoe").Id, notAdmin)
	empty := addTenant(e, "Leer", adminID(admin), isAdmin)

	const migration = "../platform/database/migrations/000016_club_setup."
	for _, direction := range []string{"down", "up"} {
		sql, err := os.ReadFile(migration + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := e.owner.Exec(context.Background(), string(sql)); err != nil {
			t.Fatal(err)
		}
	}
	for tenant, want := range map[uuid.UUID]bool{withArea: true, withMember: true, withAccounts: true, empty: false} {
		if got := setupOf(admin, tenant).Finished; got != want {
			t.Errorf("tenant %s: finished = %v, want %v", tenant, got, want)
		}
	}
}
