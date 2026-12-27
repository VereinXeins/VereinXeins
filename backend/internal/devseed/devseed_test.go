package devseed_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/devseed"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/testsupport"
)

func TestRun(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	ctx := context.Background()

	if err := devseed.Run(ctx, pool, devseed.Accounts); err != nil {
		t.Fatalf("seed: %v", err)
	}

	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	areaSvc := areas.NewService(pool)
	client := auth.Client{IP: "127.0.0.1"}
	for _, acc := range devseed.Accounts {
		account, _, err := authSvc.Login(ctx, acc.Username, acc.Password, client)
		if err != nil {
			t.Fatalf("login %s: %v", acc.Username, err)
		}
		if account.MustChangePassword {
			t.Errorf("%s must change password", acc.Username)
		}
		p, err := account.In(account.Memberships[0].TenantID)
		if err != nil {
			t.Fatal(err)
		}
		visible, err := areaSvc.List(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		want := len(acc.Areas)
		if acc.Areas == nil {
			want = 3
		}
		if len(visible) != want {
			t.Errorf("%s sees %d areas, want %d", acc.Username, len(visible), want)
		}
	}

	if err := devseed.Run(ctx, pool, devseed.Accounts); !errors.Is(err, devseed.ErrNotEmpty) {
		t.Fatalf("second run: got %v, want ErrNotEmpty", err)
	}
}

func TestRunWithSharedPassword(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	ctx := context.Background()
	const password = "gemeinsames-testpasswort"

	if err := devseed.Run(ctx, pool, devseed.WithPassword(password)); err != nil {
		t.Fatalf("seed: %v", err)
	}
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	for _, acc := range devseed.Accounts {
		if _, _, err := authSvc.Login(ctx, acc.Username, password, auth.Client{IP: "127.0.0.1"}); err != nil {
			t.Errorf("login %s with shared password: %v", acc.Username, err)
		}
		if _, _, err := authSvc.Login(ctx, acc.Username, acc.Password, auth.Client{IP: "127.0.0.1"}); err == nil {
			t.Errorf("%s still accepts the public development password", acc.Username)
		}
	}
}
