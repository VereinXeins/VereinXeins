package testsupport

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
)

const appRole = "vereinxeins_test_app"

// NewDatabase creates an empty, migrated database for one test and drops it afterwards.
// app has the same limited rights as the backend in production; owner is for arranging and inspecting data.
// TEST_DATABASE_URL must point to a server where the user may create databases.
func NewDatabase(t *testing.T) (app, owner *pgxpool.Pool) {
	t.Helper()
	adminURL := os.Getenv("TEST_DATABASE_URL")
	if adminURL == "" {
		t.Skip("TEST_DATABASE_URL not set; run `make test-backend` to start a test database")
	}

	ctx := context.Background()
	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		t.Fatalf("connect admin db: %v", err)
	}
	t.Cleanup(func() { _ = admin.Close(ctx) })

	if err := ensureAppRole(ctx, admin); err != nil {
		t.Fatalf("create app role: %v", err)
	}

	suffix := make([]byte, 6)
	if _, err := rand.Read(suffix); err != nil {
		t.Fatal(err)
	}
	name := "test_" + hex.EncodeToString(suffix)
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create database: %v", err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Errorf("drop database %s: %v", name, err)
		}
	})

	u, err := url.Parse(adminURL)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	u.Path = "/" + name
	dbURL := u.String()

	if owner, err = database.Connect(ctx, dbURL); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(owner.Close)
	// Like deploy/postgres/create-database.psql, so a migration that needs further grants fails here as well.
	if _, err := owner.Exec(ctx, "ALTER DEFAULT PRIVILEGES GRANT USAGE ON SCHEMAS TO "+appRole+
		"; ALTER DEFAULT PRIVILEGES GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "+appRole+
		"; ALTER DEFAULT PRIVILEGES GRANT USAGE, SELECT ON SEQUENCES TO "+appRole); err != nil {
		t.Fatalf("grant: %v", err)
	}
	if err := database.Migrate(dbURL); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	config, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		t.Fatalf("parse config: %v", err)
	}
	config.AfterConnect = func(ctx context.Context, c *pgx.Conn) error {
		_, err := c.Exec(ctx, "SET ROLE "+appRole)
		return err
	}
	if app, err = pgxpool.NewWithConfig(ctx, config); err != nil {
		t.Fatalf("connect as app: %v", err)
	}
	t.Cleanup(app.Close)
	return app, owner
}

// ensureAppRole creates the cluster-wide role once; test packages run in parallel.
func ensureAppRole(ctx context.Context, admin *pgx.Conn) error {
	_, err := admin.Exec(ctx, `DO $$ BEGIN
		CREATE ROLE `+appRole+` NOLOGIN;
	EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
	END $$`)
	return err
}
