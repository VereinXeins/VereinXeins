package app_test

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func TestAuditLogStoresNoPersonNames(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV")
	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "zoe-login@example.org", DisplayName: "Zoe Zuarbeit", Role: api.Contributor, Departments: []api.Department{}, AreaIds: []int64{area.Id},
	}, &created)
	zoe := created.User
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse", HolderId: &zoe.Id})
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/offices/%d", office.Id), api.UpdateOfficeRequest{Version: office.Version, Name: "Kasse", DeputyId: &zoe.Id}, nil)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", zoe.Id), api.UpdateUserRequest{
		Version:     zoe.Version,
		DisplayName: "Zoe Neuname", Role: api.Contributor, Active: true, Departments: []api.Department{}, AreaIds: []int64{area.Id},
	}, nil)
	admin.mustDo(http.StatusOK, "POST", fmt.Sprintf("/t/users/%d/password-reset", zoe.Id), nil, nil)
	setActive(admin, zoe, false)
	createOffice(admin, area.Id, api.OfficeInput{Name: "Presse"})
	admin.mustDo(http.StatusNoContent, "DELETE", fmt.Sprintf("/t/offices/%d", office.Id), nil, nil)

	var stored string
	if err := e.owner.QueryRow(context.Background(), "SELECT string_agg(a::text, ' ') FROM audit_log a").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Zoe", "zoe-login", "Ada", "Admin\""} {
		if strings.Contains(stored, name) {
			t.Errorf("audit log contains %q: %s", name, stored)
		}
	}
}

func TestAuditLogShowsCurrentNames(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	zoe := createUser(admin, "zoe")
	zoe.DisplayName = "Zoe Neuname"
	setActive(admin, zoe, true)

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit", nil, &page)
	for _, entry := range page.Entries[:2] {
		if entry.ActorName != "Ada Admin" {
			t.Errorf("%s: actor %q", entry.Action, entry.ActorName)
		}
		if entry.SubjectName == nil || *entry.SubjectName != "Zoe Neuname" {
			t.Errorf("%s: subject %v", entry.Action, entry.SubjectName)
		}
		if entry.EntityId == nil || *entry.EntityId != fmt.Sprint(zoe.Id) {
			t.Errorf("%s: entity %v", entry.Action, entry.EntityId)
		}
	}
}

func TestAuditLogKeepsOlderEntriesReadable(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	if _, err := e.owner.Exec(context.Background(), `INSERT INTO audit_log (tenant_id, actor_name, action, entity_type, entity_id, summary)
		VALUES ($1, 'Frühere Person', 'user.created', 'user', 1, 'Konto "ada" (Ada Admin) angelegt')`, e.tenant); err != nil {
		t.Fatal(err)
	}

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	entry := page.Entries[0]
	if entry.ActorName != "Frühere Person" || entry.EntityId == nil || *entry.EntityId != "1" || entry.SubjectName != nil {
		t.Errorf("unexpected entry: %+v", entry)
	}
}
