// Package devseed fills an empty local or test database with one demo club and fixed accounts.
// It goes through the regular services so that validation and audit entries match real use.
package devseed

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantmodules"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantsetup"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var ErrNotEmpty = errors.New("database already has accounts; run `make reset` first")

type Account struct {
	Username    string
	DisplayName string
	Password    string
	// Access summarises the rights for people who read the list of accounts.
	Access string
}

const (
	admin    = "admin@example.org"
	zuarbeit = "zuarbeit@example.org"
	bezirk   = "bezirk@example.org"
)

var Accounts = []Account{
	{Username: admin, DisplayName: "Ada Admin (Vorstand)", Password: "admin-passwort", Access: "Betreiber und Admin, Ressorts Verwaltung und Vorstand"},
	{Username: zuarbeit, DisplayName: "Zoe Zuarbeit (Jugend)", Password: "zuarbeit-passwort", Access: "Zuarbeit, Ressorts Jugend und Mitgliederverwaltung"},
	{Username: bezirk, DisplayName: "Ben Zuarbeit (Sport)", Password: "bezirk-passwort", Access: "Zuarbeit, Ressorts Sport und Veranstaltungen"},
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

var seedClient = auth.Client{IP: "127.0.0.1", UserAgent: "devseed"}

// Run starts one run of each given process. Without any, the module for processes stays off.
func Run(ctx context.Context, pool *pgxpool.Pool, accounts []Account, definitions ...processes.Definition) error {
	catalog, err := app.Catalog()
	if err != nil {
		return err
	}
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: time.Minute, Catalog: catalog})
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

	berlin, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		return fmt.Errorf("load time zone: %w", err)
	}
	y, m, d := time.Now().In(berlin).Date()

	s := &seeder{pool: pool, catalog: catalog, today: time.Date(y, m, d, 0, 0, 0, 0, time.UTC), auth: authSvc, processes: definitions, accounts: map[string]Account{}, areaIDs: map[string]int64{}, officeIDs: map[office]int64{}, principals: map[string]access.Principal{}}
	for _, a := range accounts {
		// The services leave this to the API, which would later refuse the login.
		if n := utf8.RuneCountInString(a.Password); n < 8 || n > 256 {
			return fmt.Errorf("password of %q needs 8 to 256 characters", a.Username)
		}
		s.accounts[a.Username] = a
	}
	// The order matters: later steps use the areas, rights and members of the earlier ones.
	for _, step := range []struct {
		name string
		run  func(context.Context) error
	}{
		{"club", s.createClub},
		{"areas", s.createAreas},
		{"accounts", s.createAccounts},
		{"offices", s.createOffices},
		{"members", s.createMembers},
		{"channels", s.chooseChannels},
		{"surveys", s.createSurveys},
		{"tasks", s.createTasks},
		{"processes", s.startProcesses},
		{"finished setup", s.finishSetup},
	} {
		if err := step.run(ctx); err != nil {
			return fmt.Errorf("seed %s: %w", step.name, err)
		}
	}
	return nil
}

type office struct{ area, name string }

type seeder struct {
	pool      *pgxpool.Pool
	catalog   access.Catalog
	auth      *auth.Service
	processes []processes.Definition
	accounts  map[string]Account
	tenantID  uuid.UUID
	// today is the day in Germany as midnight UTC, the form in which the services expect dates.
	today   time.Time
	areaIDs map[string]int64
	// officeIDs needs the area as well, because several areas have an office with the same name.
	officeIDs map[office]int64
	// principals has the accounts with the rights they had when they last signed in.
	principals map[string]access.Principal
}

func (s *seeder) createClub(ctx context.Context) error {
	account := s.accounts[admin]
	a, session, err := s.auth.Setup(ctx, auth.SetupInput{
		TenantName: clubName, TenantKind: "club", Username: account.Username, DisplayName: account.DisplayName, Password: account.Password,
	}, seedClient)
	if err != nil {
		return err
	}
	s.tenantID = a.Memberships[0].TenantID
	if s.principals[admin], err = a.In(s.tenantID); err != nil {
		return err
	}
	return s.auth.Logout(ctx, session.Token)
}

func (s *seeder) createAreas(ctx context.Context) error {
	svc := areas.NewService(s.pool)
	for _, a := range demoAreas {
		created, err := svc.Create(ctx, s.principals[admin], areas.AreaInput{Name: a.name, Active: true})
		if err != nil {
			return fmt.Errorf("%q: %w", a.name, err)
		}
		if a.inactive {
			if _, err := svc.Update(ctx, s.principals[admin], created.ID, areas.AreaInput{Name: a.name, Active: false, Version: created.Version}); err != nil {
				return fmt.Errorf("deactivate %q: %w", a.name, err)
			}
		}
		s.areaIDs[a.name] = created.ID
	}
	return nil
}

func (s *seeder) createAccounts(ctx context.Context) error {
	svc := users.NewService(s.pool)
	list, err := svc.List(ctx, s.principals[admin])
	if err != nil {
		return err
	}
	self := list[0]
	if _, err := svc.Update(ctx, s.principals[admin], self.ID, users.UpdateInput{
		Version: self.Version, DisplayName: self.DisplayName, Role: self.Role, Active: true, Departments: append(slices.Clone(self.Departments), adminDepartments...),
	}); err != nil {
		return fmt.Errorf("%q: %w", admin, err)
	}

	own, err := departments.NewService(s.pool, s.catalog).Create(ctx, s.principals[admin], ownDepartment, nil)
	if err != nil {
		return fmt.Errorf("department %q: %w", ownDepartment, err)
	}
	for i, c := range demoContributors {
		if i == len(demoContributors)-1 {
			c.departments = append(slices.Clone(c.departments), access.Department(own.Key))
		}
		ids := make([]int64, 0, len(c.areas))
		for _, name := range c.areas {
			ids = append(ids, s.areaIDs[name])
		}
		_, temporary, err := svc.Create(ctx, s.principals[admin], users.CreateInput{
			Username: c.username, DisplayName: s.accounts[c.username].DisplayName, Role: access.RoleContributor,
			Departments: c.departments, AreaIDs: ids,
		})
		if err != nil {
			return fmt.Errorf("%q: %w", c.username, err)
		}
		if err := s.setOwnPassword(ctx, c.username, temporary); err != nil {
			return fmt.Errorf("set password %q: %w", c.username, err)
		}
	}
	return s.signIn(ctx)
}

func (s *seeder) setOwnPassword(ctx context.Context, username, temporary string) error {
	a, session, err := s.auth.Login(ctx, username, temporary, seedClient)
	if err != nil {
		return err
	}
	if err := s.auth.ChangePassword(ctx, a, seedClient, session.Token, temporary, s.accounts[username].Password); err != nil {
		return err
	}
	return s.auth.Logout(ctx, session.Token)
}

// signIn reads the rights of all accounts, so later steps act with exactly what the people may do.
// It has to be repeated after switching on a module.
func (s *seeder) signIn(ctx context.Context) error {
	for username, account := range s.accounts {
		a, session, err := s.auth.Login(ctx, username, account.Password, seedClient)
		if err != nil {
			return fmt.Errorf("login %q: %w", username, err)
		}
		if s.principals[username], err = a.In(s.tenantID); err != nil {
			return err
		}
		if err := s.auth.Logout(ctx, session.Token); err != nil {
			return err
		}
	}
	return nil
}

func (s *seeder) switchOn(ctx context.Context, module tenantmodules.Manifest) error {
	if _, err := tenantmodules.NewService(s.pool, module).SetEnabled(ctx, s.principals[admin].Account, s.tenantID, module.Key, true); err != nil {
		return fmt.Errorf("switch on: %w", err)
	}
	return s.signIn(ctx)
}

func (s *seeder) createOffices(ctx context.Context) error {
	svc := areas.NewService(s.pool)
	for _, o := range demoOffices {
		in := areas.OfficeInput{Name: o.name, HolderID: s.idOf(o.holder), DeputyID: s.idOf(o.deputy)}
		created, err := svc.CreateOffice(ctx, s.principals[admin], s.areaIDs[o.area], in)
		if err != nil {
			return fmt.Errorf("%q: %w", o.name, err)
		}
		s.officeIDs[office{o.area, o.name}] = created.ID
	}
	return nil
}

func (s *seeder) idOf(username string) *int64 {
	if username == "" {
		return nil
	}
	id := s.principals[username].ID
	return &id
}

func (s *seeder) createMembers(ctx context.Context) error {
	svc := members.NewService(s.pool)
	for _, m := range demoMembers {
		if _, err := svc.Create(ctx, s.principals[zuarbeit], m); err != nil {
			return fmt.Errorf("%q: %w", m.LastName, err)
		}
	}
	former, err := svc.Create(ctx, s.principals[zuarbeit], formerMember)
	if err != nil {
		return err
	}
	_, err = svc.Update(ctx, s.principals[zuarbeit], former.ID, members.UpdateInput{Input: formerMember, Active: false, Version: former.Version})
	return err
}

func (s *seeder) chooseChannels(ctx context.Context) error {
	svc := channels.NewService(s.pool)
	for _, c := range demoChannels {
		c.Used, c.Version = true, 1
		if _, err := svc.Update(ctx, s.principals[admin], c); err != nil {
			return fmt.Errorf("%q: %w", c.Key, err)
		}
	}
	return nil
}

// finishSetup spares the demo club the guided setup, which is meant for clubs without data.
func (s *seeder) finishSetup(ctx context.Context) error {
	p := s.principals[admin]
	setup := p.Memberships[0].Setup
	setup.Finished = true
	_, err := tenantsetup.NewService(s.pool).Update(ctx, p, setup)
	return err
}
