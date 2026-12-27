package app_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// Tables that hold platform data although they mention a tenant.
var platformTables = []string{"memberships", "tenant_modules"}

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
	e := newEnv(t)
	ctx := context.Background()
	admin := setupAdmin(t, e)
	first := e.tenant
	user := createUser(admin, "zoe", createArea(admin, "Jugend").Id)
	createOffice(admin, listAreas(admin)[0].Id, api.OfficeInput{Name: "Leitung", HolderId: &user.Id})
	second := addTenant(e, "Zweitverein", adminID(admin), api.Admin)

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
	for _, table := range []string{"areas", "user_areas", "offices", "audit_log"} {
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
	zoe := createUser(admin, "zoe")
	second := addTenant(e, "Zweitverein", adminID(admin), api.Admin)
	e.tenant = second
	own := createArea(admin, "Jugend")

	for name, insert := range map[string]struct {
		sql  string
		args []any
	}{
		"office in foreign area":   {"INSERT INTO offices (tenant_id, area_id, name) VALUES ($1, $2, 'X')", []any{second, area.Id}},
		"office of foreign person": {"INSERT INTO offices (tenant_id, area_id, name, holder_id) VALUES ($1, $2, 'X', $3)", []any{second, own.Id, zoe.Id}},
		"foreign person in area":   {"INSERT INTO user_areas (tenant_id, area_id, user_id) VALUES ($1, $2, $3)", []any{second, own.Id, zoe.Id}},
	} {
		if _, err := e.owner.Exec(ctx, insert.sql, insert.args...); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}
