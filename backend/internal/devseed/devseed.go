// Package devseed fills an empty local or test database with fixed demo accounts and areas.
// It goes through the regular services so that validation and audit entries match real use.
package devseed

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var ErrNotEmpty = errors.New("database already has accounts; run `make reset` first")

type Account struct {
	Username    string
	DisplayName string
	Password    string
	Role        access.Role
	Areas       []string
}

var Accounts = []Account{
	{Username: "admin@example.org", DisplayName: "Ada Admin", Password: "admin-passwort", Role: access.RoleAdmin},
	{Username: "zuarbeit@example.org", DisplayName: "Zoe Zuarbeit", Password: "zuarbeit-passwort", Role: access.RoleContributor,
		Areas: []string{"Musikverein Beispielstadt"}},
	{Username: "bezirk@example.org", DisplayName: "Ben Bezirk", Password: "bezirk-passwort", Role: access.RoleContributor,
		Areas: []string{"Bezirk Beispielland", "Sportverein Beispieldorf"}},
}

// WithPassword returns the demo accounts with one shared password. Test servers need it
// because the default passwords are public in this repository.
func WithPassword(password string) []Account {
	accounts := slices.Clone(Accounts)
	for i := range accounts {
		accounts[i].Password = password
	}
	return accounts
}

const demoTenant = "Beispielverein"

var demoAreas = []areas.AreaInput{
	{Name: "Musikverein Beispielstadt", Active: true},
	{Name: "Sportverein Beispieldorf", Active: true},
	{Name: "Bezirk Beispielland", Active: true},
}

type demoOffice struct {
	area, name, holder, deputy string
}

var demoOffices = []demoOffice{
	{area: "Musikverein Beispielstadt", name: "Vorsitz", holder: "zuarbeit@example.org", deputy: "admin@example.org"},
	{area: "Musikverein Beispielstadt", name: "Kasse", holder: "admin@example.org"},
	{area: "Bezirk Beispielland", name: "Bezirksvorsitz", holder: "bezirk@example.org", deputy: "admin@example.org"},
}

var seedClient = auth.Client{IP: "127.0.0.1", UserAgent: "devseed"}

func Run(ctx context.Context, pool *pgxpool.Pool, accounts []Account) error {
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: time.Minute})
	if err != nil {
		return err
	}
	empty, err := authSvc.SetupRequired(ctx)
	if err != nil {
		return err
	}
	if !empty {
		return ErrNotEmpty
	}

	first := accounts[0]
	account, _, err := authSvc.Setup(ctx, auth.SetupInput{TenantName: demoTenant, TenantKind: "club", Username: first.Username, DisplayName: first.DisplayName, Password: first.Password}, seedClient)
	if err != nil {
		return fmt.Errorf("setup admin: %w", err)
	}
	admin, err := account.In(account.Memberships[0].TenantID)
	if err != nil {
		return err
	}

	areaSvc := areas.NewService(pool)
	areaIDs := map[string]int64{}
	for _, in := range demoAreas {
		a, err := areaSvc.Create(ctx, admin, in)
		if err != nil {
			return fmt.Errorf("create area %q: %w", in.Name, err)
		}
		areaIDs[a.Name] = a.ID
	}

	userSvc := users.NewService(pool)
	userIDs := map[string]int64{first.Username: admin.ID}
	for _, acc := range accounts[1:] {
		ids := make([]int64, 0, len(acc.Areas))
		for _, name := range acc.Areas {
			ids = append(ids, areaIDs[name])
		}
		u, tempPassword, err := userSvc.Create(ctx, admin, users.CreateInput{
			Username: acc.Username, DisplayName: acc.DisplayName, Role: acc.Role, AreaIDs: ids,
		})
		if err != nil {
			return fmt.Errorf("create user %q: %w", acc.Username, err)
		}
		if err := setOwnPassword(ctx, authSvc, acc.Username, tempPassword, acc.Password); err != nil {
			return err
		}
		userIDs[acc.Username] = u.ID
	}

	for _, o := range demoOffices {
		in := areas.OfficeInput{Name: o.name, HolderID: idOf(userIDs, o.holder), DeputyID: idOf(userIDs, o.deputy)}
		if _, err := areaSvc.CreateOffice(ctx, admin, areaIDs[o.area], in); err != nil {
			return fmt.Errorf("create office %q: %w", o.name, err)
		}
	}
	return nil
}

func setOwnPassword(ctx context.Context, authSvc *auth.Service, username, tempPassword, password string) error {
	p, session, err := authSvc.Login(ctx, username, tempPassword, seedClient)
	if err != nil {
		return fmt.Errorf("login %q: %w", username, err)
	}
	if err := authSvc.ChangePassword(ctx, p, seedClient, session.Token, tempPassword, password); err != nil {
		return fmt.Errorf("set password %q: %w", username, err)
	}
	return authSvc.Logout(ctx, session.Token)
}

func idOf(ids map[string]int64, username string) *int64 {
	if username == "" {
		return nil
	}
	id := ids[username]
	return &id
}
