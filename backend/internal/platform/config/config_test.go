package config_test

import (
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/config"
)

func TestLoadDeploymentSettings(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/db")

	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.MigrateOnStart || cfg.SampleProcess || len(cfg.TrustedProxies) != 0 {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}

	t.Setenv("MIGRATE_ON_START", "false")
	t.Setenv("TRUSTED_PROXIES", "172.30.10.0/24, 10.0.0.0/8")
	cfg, err = config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MigrateOnStart || len(cfg.TrustedProxies) != 2 || cfg.TrustedProxies[0].String() != "172.30.10.0/24" {
		t.Fatalf("unexpected config: %+v", cfg)
	}

	t.Setenv("TRUSTED_PROXIES", "172.30.10.1")
	if _, err := config.Load(); err == nil {
		t.Fatal("an address without a prefix length should be rejected")
	}
}

func TestSandboxesAreRefusedOnAPublicServer(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/db")
	t.Setenv("MAIL_SANDBOX", "mail:1025")
	if _, err := config.Load(); err == nil {
		t.Fatal("a sandbox with secure cookies should be rejected")
	}

	t.Setenv("COOKIE_SECURE", "false")
	t.Setenv("PUBLIC_URL", "https://app.example")
	if _, err := config.Load(); err == nil {
		t.Fatal("a sandbox behind an https address should be rejected")
	}

	t.Setenv("PUBLIC_URL", "http://localhost:15173")
	if _, err := config.Load(); err != nil {
		t.Fatalf("local development should start: %v", err)
	}

	t.Setenv("MAIL_SANDBOX", "")
	t.Setenv("MICROSOFT_SANDBOX", "http://microsoft:8080")
	t.Setenv("COOKIE_SECURE", "true")
	if _, err := config.Load(); err == nil {
		t.Fatal("the imitation of Microsoft should be rejected on a public server")
	}
}
