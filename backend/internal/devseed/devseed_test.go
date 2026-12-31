package devseed_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/appfunctions/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/appfunctions/tasks"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/devseed"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes/sample"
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
	want := []struct {
		operator                                   bool
		areas, offices, surveys, running, answered int
		tasks, ownTasks                            int
	}{{true, 6, 5, 3, 2, 1, 12, 7}, {false, 2, 2, 3, 2, 1, 3, 3}, {false, 3, 3, 3, 2, 1, 5, 2}}
	for i, acc := range devseed.Accounts {
		account, _, err := authSvc.Login(ctx, acc.Username, acc.Password, auth.Client{IP: "127.0.0.1"})
		if err != nil {
			t.Fatalf("login %s: %v", acc.Username, err)
		}
		if account.MustChangePassword || account.DisplayName != acc.DisplayName {
			t.Errorf("unexpected account: %+v", account)
		}
		overview, err := areas.NewService(pool).Overview(ctx, account)
		if err != nil {
			t.Fatal(err)
		}
		if len(overview) != 1 || overview[0].Membership.Name != "Sportverein Beispieldorf" {
			t.Fatalf("%s: got %+v, want the one demo club", acc.Username, overview)
		}
		got := want[i]
		got.operator, got.areas, got.offices = account.Operator, len(overview[0].Areas), len(overview[0].Offices)

		principal, err := account.In(overview[0].Membership.TenantID)
		if err != nil {
			t.Fatal(err)
		}
		if own := len(principal.Departments) - 2; acc.Username == devseed.Accounts[2].Username && (own != 1 || principal.Departments[2].IsStandard()) {
			t.Errorf("%s: departments %v, want two standard ones and the own one of the club", acc.Username, principal.Departments)
		}
		list, err := surveys.NewService(pool, nil, "").List(ctx, principal)
		if err != nil {
			t.Fatal(err)
		}
		got.surveys, got.running, got.answered = len(list), 0, 0
		for _, s := range list {
			if s.Status == surveys.Running {
				got.running++
			}
			if s.Responded > 0 {
				got.answered++
			}
		}
		all, err := tasks.NewService(pool).List(ctx, principal, true, nil, false)
		if err != nil {
			t.Fatal(err)
		}
		own, err := tasks.NewService(pool).Mine(ctx, account, tasks.MineOptions{})
		if err != nil {
			t.Fatal(err)
		}
		got.tasks, got.ownTasks = len(all), len(own)
		if got != want[i] {
			t.Errorf("%s: got %+v, want %+v", acc.Username, got, want[i])
		}
		ownRoles := map[string]tasks.Role{}
		for _, o := range own {
			ownRoles[o.Title] = o.Role
		}
		switch i {
		case 0:
			checkTaskBoard(t, all)
		case 1:
			if ownRoles["Turnmatten prüfen"] != tasks.RoleResponsible || ownRoles["Zeltlager der Jugend vorbereiten"] != tasks.RoleStep {
				t.Errorf("%s: own tasks %v, want the one of the office and the one with a step", acc.Username, ownRoles)
			}
		case 2:
			if ownRoles["Spielplan der Rückrunde aushängen"] != tasks.RoleResponsible {
				t.Errorf("%s: own tasks %v, want the one of the office", acc.Username, ownRoles)
			}
		}

		if slices.Contains(principal.AppFunctions, processes.Manifest.Key) {
			t.Errorf("%s: processes are switched on although none was given", acc.Username)
		}
		if !account.Memberships[0].Setup.Finished {
			t.Errorf("%s: the demo club still asks for its setup", acc.Username)
		}

		people, err := members.NewService(pool).List(ctx, principal)
		if err != nil {
			t.Fatal(err)
		}
		if len(people) != 30 {
			t.Errorf("%s sees %d members, want 30", acc.Username, len(people))
		}

		isAdmin := i == 0
		if _, err := audit.NewService(pool).List(ctx, principal, 10, nil); (err == nil) != isAdmin {
			t.Errorf("%s reading the audit log: %v", acc.Username, err)
		}
		if principal.Has(mail.PermManage) != isAdmin {
			t.Errorf("%s: managing the mailbox, which only the administration department allows, is %v", acc.Username, !isAdmin)
		}
	}

	if err := devseed.Run(ctx, pool, devseed.Accounts); !errors.Is(err, devseed.ErrNotEmpty) {
		t.Fatalf("second run: got %v, want ErrNotEmpty", err)
	}
}

func checkTaskBoard(t *testing.T, all []tasks.Task) {
	t.Helper()
	labels := map[string]bool{}
	viaOffice, ideas, twoLabels := 0, 0, 0
	for _, task := range all {
		if task.OfficeInCharge && task.Responsible != nil {
			viaOffice++
		}
		if tasks.Status(task.Status) == tasks.Idea && task.Responsible == nil && task.Deputy == nil {
			ideas++
		}
		if len(task.Labels) > 1 {
			twoLabels++
		}
		for _, l := range task.Labels {
			labels[l.Name] = true
		}
	}
	if viaOffice != 2 || ideas != 1 || twoLabels == 0 || len(labels) != 3 {
		t.Errorf("got %d office tasks, %d ideas, %d with two labels, labels %v", viaOffice, ideas, twoLabels, labels)
	}
}

func TestRunSeedsGivenProcesses(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	ctx := context.Background()
	if err := devseed.Run(ctx, pool, devseed.Accounts, sample.Definition); err != nil {
		t.Fatalf("seed: %v", err)
	}
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	svc, err := processes.NewService(pool, sample.Definition)
	if err != nil {
		t.Fatal(err)
	}
	for _, acc := range devseed.Accounts {
		account, _, err := authSvc.Login(ctx, acc.Username, acc.Password, auth.Client{IP: "127.0.0.1"})
		if err != nil {
			t.Fatal(err)
		}
		principal, err := account.In(account.Memberships[0].TenantID)
		if err != nil {
			t.Fatal(err)
		}
		runs, err := svc.List(ctx, principal, true)
		if err != nil {
			t.Fatal(err)
		}
		if len(runs) != 1 || runs[0].NextStep() == nil || runs[0].NextStep().Key != "approval" {
			t.Errorf("%s: got %+v, want one run waiting for its approval", acc.Username, runs)
		}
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

func TestRunRejectsPasswordsTheLoginRefuses(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	ctx := context.Background()
	for _, password := range []string{strings.Repeat("ä", 7), strings.Repeat("ä", 257)} {
		if err := devseed.Run(ctx, pool, devseed.WithPassword(password)); err == nil || errors.Is(err, devseed.ErrNotEmpty) {
			t.Errorf("%d characters: got %v, want a refusal before anything is created", len([]rune(password)), err)
		}
	}
	if err := devseed.Run(ctx, pool, devseed.WithPassword(strings.Repeat("ä", 256))); err != nil {
		t.Errorf("256 characters: %v", err)
	}
}
