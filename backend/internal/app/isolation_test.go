package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes/sample"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// Tables that hold platform data although they mention a tenant.
var platformTables = []string{"memberships", "tenant_app_functions", "departments", "membership_departments", "department_permissions"}

func TestEveryTenantTableHasRowLevelSecurity(t *testing.T) {
	e := newEnv(t)
	rows, err := e.owner.Query(context.Background(), `
		SELECT c.relname FROM pg_class c
		JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
		WHERE c.relkind = 'r' AND c.relname <> ALL($1)
		  AND NOT (c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`, platformTables)
	if err != nil {
		t.Fatal(err)
	}
	unprotected, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	if len(unprotected) != 0 {
		t.Errorf("tables with tenant_id but without row-level security: %v", unprotected)
	}
}

// Each query below lacks the tenant filter on purpose.
func TestDatabaseHidesOtherTenants(t *testing.T) {
	opts := processOptions(sample.Definition)
	opts.Mail = mail.Options{Key: mailKey}
	e := newEnvWith(t, opts)
	ctx := context.Background()
	admin := setupAdmin(t, e)
	first := e.tenant
	user := createUser(admin, "zoe", createArea(admin, "Jugend").Id)
	area := listAreas(admin)[0]
	createOffice(admin, area.Id, api.OfficeInput{Name: "Leitung", HolderId: &user.Id})
	// Switched on without the API, whose platform entry in the log would be visible without a tenant on purpose.
	if _, err := e.owner.Exec(ctx, "INSERT INTO tenant_app_functions (tenant_id, app_function, enabled) VALUES ($1, 'tasks', true), ($1, 'processes', true)", first); err != nil {
		t.Fatal(err)
	}
	task := addStep(admin, createTask(admin, taskInput(area.Id, "Halle buchen")), "Anrufen")
	comment(admin, task, "Eilt")
	if _, err := e.owner.Exec(ctx, `WITH l AS (INSERT INTO tasks.labels (id, tenant_id, name) VALUES (gen_random_uuid(), $1, 'Turnier') RETURNING id)
		INSERT INTO tasks.task_labels (tenant_id, task_id, label_id) SELECT $1, $2, l.id FROM l`, first, task.Task.Id); err != nil {
		t.Fatal(err)
	}
	if _, err := e.owner.Exec(ctx, "INSERT INTO tasks.columns (tenant_id, status, name) VALUES ($1, 'idea', 'Sammelkorb')", first); err != nil {
		t.Fatal(err)
	}
	giveDepartments(admin, adminID(admin), "events")
	startRun(admin)
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/email", channelInput(1, true, ""), nil)
	admin.mustDo(http.StatusOK, "PUT", "/t/mailbox", mailboxInput(0, "geheim"), nil)
	if _, err := e.owner.Exec(ctx, `WITH m AS (INSERT INTO members (id, tenant_id, first_name, last_name, target_groups) VALUES (gen_random_uuid(), $1, 'Mia', 'Muster', '{hobby_player}') RETURNING id)
		INSERT INTO mail_messages (id, tenant_id, occasion, subject_id, member_id) SELECT gen_random_uuid(), $1, 'test', gen_random_uuid(), m.id FROM m`, first); err != nil {
		t.Fatal(err)
	}
	second := addTenant(e, "Zweitverein", adminID(admin), isAdmin)

	count := func(tenant uuid.UUID, table string) (n int) {
		t.Helper()
		err := pgx.BeginFunc(ctx, e.app, func(tx pgx.Tx) error {
			if tenant != uuid.Nil {
				if err := store.New(tx).SetTenant(ctx, tenant.String()); err != nil {
					return err
				}
			}
			return tx.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&n)
		})
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	for _, table := range []string{"areas", "user_areas", "offices", "audit_log", "tenant_channels", "tenant_mailboxes", "mail_messages", "tasks.tasks", "tasks.steps", "tasks.comments", "tasks.labels", "tasks.task_labels", "tasks.columns", "processes.runs", "processes.steps"} {
		if count(first, table) == 0 {
			t.Errorf("%s: own rows are hidden", table)
		}
		if n := count(second, table); n != 0 {
			t.Errorf("%s: %d foreign rows are visible", table, n)
		}
		if n := count(uuid.Nil, table); n != 0 {
			t.Errorf("%s: %d rows are visible without a tenant", table, n)
		}
	}

	err := database.InTenant(ctx, e.app, second, func(q *store.Queries) error {
		_, err := q.CreateArea(ctx, store.CreateAreaParams{TenantID: first, Name: "Untergeschoben"})
		return err
	})
	if err == nil {
		t.Error("a row for another tenant was accepted")
	}
}

func TestDatabaseRejectsReferencesAcrossTenants(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := setupAdmin(t, e)
	area := createArea(admin, "Jugend")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Leitung"})
	zoe := createUser(admin, "zoe")
	const (
		taskSQL       = "INSERT INTO tasks.tasks (id, title, description, priority, tenant_id, area_id, created_by) VALUES (gen_random_uuid(), 'X', '', 'normal', "
		officeTaskSQL = "INSERT INTO tasks.tasks (id, title, description, priority, tenant_id, area_id, created_by, office_id) VALUES (gen_random_uuid(), 'X', '', 'normal', "
	)
	second := addTenant(e, "Zweitverein", adminID(admin), isAdmin)
	e.tenant = second
	own := createArea(admin, "Jugend")

	if _, err := e.owner.Exec(ctx, taskSQL+"$1, $2, $3)", second, own.Id, adminID(admin)); err != nil {
		t.Fatalf("a valid task was rejected: %v", err)
	}
	for name, insert := range map[string]struct {
		sql  string
		args []any
	}{
		"office in foreign area":   {"INSERT INTO offices (tenant_id, area_id, name) VALUES ($1, $2, 'X')", []any{second, area.Id}},
		"office of foreign person": {"INSERT INTO offices (tenant_id, area_id, name, holder_id) VALUES ($1, $2, 'X', $3)", []any{second, own.Id, zoe.Id}},
		"task in foreign area":     {taskSQL + "$1, $2, $3)", []any{second, area.Id, adminID(admin)}},
		"task with foreign office": {officeTaskSQL + "$1, $2, $3, $4)", []any{second, own.Id, adminID(admin), office.Id}},
		"task of foreign person":   {taskSQL + "$1, $2, $3)", []any{second, own.Id, zoe.Id}},
		"foreign person in area":   {"INSERT INTO user_areas (tenant_id, area_id, user_id) VALUES ($1, $2, $3)", []any{second, own.Id, zoe.Id}},
	} {
		if _, err := e.owner.Exec(ctx, insert.sql, insert.args...); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}
