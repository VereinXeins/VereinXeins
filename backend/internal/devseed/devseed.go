// Package devseed fills an empty local or test database with fixed demo tenants and accounts.
// It goes through the regular services so that validation and audit entries match real use.
package devseed

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantmodules"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenants"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var ErrNotEmpty = errors.New("database already has accounts; run `make reset` first")

type Account struct {
	Username    string
	DisplayName string
	Password    string
	// Access summarises the memberships for people who read the list of accounts.
	Access string
}

const (
	admin    = "admin@example.org"
	zuarbeit = "zuarbeit@example.org"
	bezirk   = "bezirk@example.org"
)

var Accounts = []Account{
	{Username: admin, DisplayName: "Ada Admin", Password: "admin-passwort", Access: "Betreiber, Admin im Musik- und Sportverein"},
	{Username: zuarbeit, DisplayName: "Zoe Zuarbeit", Password: "zuarbeit-passwort", Access: "Zuarbeit im Musikverein"},
	{Username: bezirk, DisplayName: "Ben Bezirk", Password: "bezirk-passwort", Access: "Admin im Bezirk, Zuarbeit im Sportverein"},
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

type demoTenant struct {
	name, kind, admin string
	areas             []string
	contributors      []demoContributor
	offices           []demoOffice
	members           []members.Input
	surveys           []demoSurvey
}

type demoSurvey struct {
	responsible string
	input       surveys.Input
}

type demoContributor struct {
	username    string
	departments []access.Department
	areas       []string
}

type demoOffice struct {
	area, name, holder, deputy string
}

// The first tenant is created by the first-time setup and therefore belongs to the first account.
var demoTenants = []demoTenant{
	{
		name: "Musikverein Beispielstadt", kind: "club", admin: admin,
		areas:        []string{"Hauptorchester", "Jugendorchester"},
		contributors: []demoContributor{{zuarbeit, []access.Department{access.DepartmentYouth}, []string{"Jugendorchester"}}},
		offices: []demoOffice{
			{area: "Hauptorchester", name: "Kasse", holder: admin},
			{area: "Jugendorchester", name: "Leitung", holder: zuarbeit, deputy: admin},
		},
	},
	{
		name: "Bezirk Beispielland", kind: "district", admin: bezirk,
		areas:   []string{"Spielbetrieb"},
		offices: []demoOffice{{area: "Spielbetrieb", name: "Spielleitung", holder: bezirk}},
	},
	{
		name: "Sportverein Beispieldorf", kind: "club", admin: admin,
		areas:        []string{"Tischtennis", "Turnen"},
		contributors: []demoContributor{{bezirk, []access.Department{access.DepartmentSports, access.DepartmentEvents}, []string{"Tischtennis"}}},
		offices:      []demoOffice{{area: "Tischtennis", name: "Abteilungsleitung", holder: admin, deputy: bezirk}},
		members: []members.Input{
			{FirstName: "Hanna", LastName: "Hobby", Email: "hanna@example.org", TargetGroups: []members.TargetGroup{members.HobbyPlayer}},
			{FirstName: "Jonas", LastName: "Jung", GuardianName: "Julia Jung", Email: "julia@example.org", TargetGroups: []members.TargetGroup{members.ActiveYouth}},
			{FirstName: "Emil", LastName: "Erwachsen", Phone: "0000 123456", TargetGroups: []members.TargetGroup{members.ActiveAdult}},
			{FirstName: "Paula", LastName: "Passiv", Email: "paula@example.org", TargetGroups: []members.TargetGroup{members.Passive}},
		},
		surveys: []demoSurvey{{bezirk, surveys.Input{
			Name: "Anmeldung Sommerfest", Description: "Ziel: Wir planen Essen und Sitzplätze nach der Zahl der Zusagen.",
			Department: access.DepartmentEvents, Items: summerParty(),
			TargetGroups: []members.TargetGroup{members.HobbyPlayer, members.ActiveAdult, members.Passive},
		}}},
	},
}

// summerParty asks for food and seats only if someone is coming.
func summerParty() []surveys.Item {
	option := func(label string) surveys.Option { return surveys.Option{ID: uuid.New(), Label: label} }
	no := option("Ich komme nicht")
	no.GoTo = "end"
	return []surveys.Item{
		{ID: uuid.New(), Type: surveys.Choice, Title: "Kommst du zum Sommerfest?", Required: true, Options: []surveys.Option{option("Ich komme"), no}},
		{ID: uuid.New(), Type: surveys.Text, Title: "Wie viele Personen bringst du mit?", Required: true, Format: surveys.Number},
		{ID: uuid.New(), Type: surveys.Choice, Title: "Was möchtest du essen?", AllowOther: true, Options: []surveys.Option{option("Mit Fleisch"), option("Vegetarisch")}},
	}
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

	seeder := seeder{
		auth:     authSvc,
		tenants:  tenants.NewService(pool),
		areas:    areas.NewService(pool),
		users:    users.NewService(pool),
		members:  members.NewService(pool),
		modules:  tenantmodules.NewService(pool, surveys.Manifest),
		surveys:  surveys.NewService(pool),
		accounts: map[string]Account{},
		signedIn: map[string]access.Account{},
	}
	for _, a := range accounts {
		seeder.accounts[a.Username] = a
	}
	for i, t := range demoTenants {
		if err := seeder.createTenant(ctx, t, i == 0); err != nil {
			return fmt.Errorf("seed %q: %w", t.name, err)
		}
	}
	return nil
}

type seeder struct {
	auth     *auth.Service
	tenants  *tenants.Service
	areas    *areas.Service
	users    *users.Service
	members  *members.Service
	modules  *tenantmodules.Service
	surveys  *surveys.Service
	accounts map[string]Account
	signedIn map[string]access.Account
}

func (s *seeder) createTenant(ctx context.Context, t demoTenant, first bool) error {
	tenantID, err := s.createWithAdmin(ctx, t, first)
	if err != nil {
		return err
	}
	principal := access.Principal{Account: s.signedIn[t.admin], TenantID: tenantID, Role: access.RoleAdmin}

	areaIDs := map[string]int64{}
	for _, name := range t.areas {
		a, err := s.areas.Create(ctx, principal, areas.AreaInput{Name: name, Active: true})
		if err != nil {
			return fmt.Errorf("create area %q: %w", name, err)
		}
		areaIDs[name] = a.ID
	}
	for _, c := range t.contributors {
		ids := make([]int64, 0, len(c.areas))
		for _, name := range c.areas {
			ids = append(ids, areaIDs[name])
		}
		_, password, err := s.users.Create(ctx, principal, users.CreateInput{
			Username: c.username, DisplayName: s.accounts[c.username].DisplayName, Role: access.RoleContributor,
			Departments: c.departments, AreaIDs: ids,
		})
		if err != nil {
			return fmt.Errorf("add %q: %w", c.username, err)
		}
		if err := s.setOwnPassword(ctx, c.username, password); err != nil {
			return err
		}
	}
	for _, o := range t.offices {
		in := areas.OfficeInput{Name: o.name, HolderID: s.idOf(o.holder), DeputyID: s.idOf(o.deputy)}
		if _, err := s.areas.CreateOffice(ctx, principal, areaIDs[o.area], in); err != nil {
			return fmt.Errorf("create office %q: %w", o.name, err)
		}
	}
	for _, m := range t.members {
		if _, err := s.members.Create(ctx, principal, m); err != nil {
			return fmt.Errorf("create member %q: %w", m.LastName, err)
		}
	}
	return s.createSurveys(ctx, principal, t)
}

func (s *seeder) createSurveys(ctx context.Context, admin access.Principal, t demoTenant) error {
	if len(t.surveys) == 0 {
		return nil
	}
	if _, err := s.modules.SetEnabled(ctx, s.signedIn[demoTenants[0].admin], admin.TenantID, surveys.Manifest.Key, true); err != nil {
		return fmt.Errorf("switch on surveys: %w", err)
	}
	for _, d := range t.surveys {
		responsible := access.Principal{
			Account: s.signedIn[d.responsible], TenantID: admin.TenantID, Role: access.RoleContributor,
			Departments: []access.Department{d.input.Department}, Modules: []string{surveys.Manifest.Key},
		}
		if _, err := s.surveys.Create(ctx, responsible, d.input); err != nil {
			return fmt.Errorf("create survey %q: %w", d.input.Name, err)
		}
	}
	return nil
}

func (s *seeder) createWithAdmin(ctx context.Context, t demoTenant, first bool) (uuid.UUID, error) {
	account := s.accounts[t.admin]
	if first {
		a, _, err := s.auth.Setup(ctx, auth.SetupInput{
			TenantName: t.name, TenantKind: t.kind, Username: account.Username, DisplayName: account.DisplayName, Password: account.Password,
		}, seedClient)
		if err != nil {
			return uuid.Nil, fmt.Errorf("setup: %w", err)
		}
		s.signedIn[t.admin] = a
		return a.Memberships[0].TenantID, nil
	}
	created, err := s.tenants.Create(ctx, s.signedIn[demoTenants[0].admin], tenants.CreateInput{
		Name: t.name, Kind: t.kind, AdminUsername: account.Username, AdminDisplayName: account.DisplayName,
	})
	if err != nil {
		return uuid.Nil, err
	}
	return created.Tenant.ID, s.setOwnPassword(ctx, t.admin, created.TemporaryPassword)
}

// setOwnPassword replaces a temporary password; accounts that existed before have none.
func (s *seeder) setOwnPassword(ctx context.Context, username, temporary string) error {
	if temporary == "" {
		return nil
	}
	a, session, err := s.auth.Login(ctx, username, temporary, seedClient)
	if err != nil {
		return fmt.Errorf("login %q: %w", username, err)
	}
	if err := s.auth.ChangePassword(ctx, a, seedClient, session.Token, temporary, s.accounts[username].Password); err != nil {
		return fmt.Errorf("set password %q: %w", username, err)
	}
	s.signedIn[username] = a
	return s.auth.Logout(ctx, session.Token)
}

func (s *seeder) idOf(username string) *int64 {
	if username == "" {
		return nil
	}
	id := s.signedIn[username].ID
	return &id
}
