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
	want := []struct {
		operator              bool
		tenants, areas, posts int
	}{{true, 2, 4, 3}, {false, 1, 1, 1}, {false, 2, 2, 2}}
	for i, acc := range devseed.Accounts {
		account, _, err := authSvc.Login(ctx, acc.Username, acc.Password, auth.Client{IP: "127.0.0.1"})
		if err != nil {
			t.Fatalf("login %s: %v", acc.Username, err)
		}
		if account.MustChangePassword || account.Operator != want[i].operator {
			t.Errorf("unexpected account: %+v", account)
		}
		overview, err := areaSvc.Overview(ctx, account)
		if err != nil {
			t.Fatal(err)
		}
		visible, offices := 0, 0
		for _, o := range overview {
			visible += len(o.Areas)
			offices += len(o.Offices)
		}
		if len(overview) != want[i].tenants || visible != want[i].areas || offices != want[i].posts {
			t.Errorf("%s: %d tenants, %d areas, %d offices, want %+v", acc.Username, len(overview), visible, offices, want[i])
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
