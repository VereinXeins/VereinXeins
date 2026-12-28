// Package members keeps the people of a club. They need no account; processes reach them through links.
package members

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type TargetGroup string

const (
	HobbyPlayer TargetGroup = "hobby_player"
	ActiveYouth TargetGroup = "active_youth"
	ActiveAdult TargetGroup = "active_adult"
	Passive     TargetGroup = "passive"
)

var targetGroups = []TargetGroup{HobbyPlayer, ActiveYouth, ActiveAdult, Passive}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

func requireRead(p access.Principal) error {
	if p.IsAdmin() || len(p.Departments) > 0 {
		return nil
	}
	return apperr.Forbidden("Mitglieder sehen nur Admins und Personen mit einem Ressort.")
}

func requireWrite(p access.Principal) error {
	if p.IsAdmin() || p.HasDepartment(access.DepartmentMembership) {
		return nil
	}
	return apperr.Forbidden("Mitglieder ändern nur Admins und das Ressort Mitgliederverwaltung.")
}

func (s *Service) List(ctx context.Context, p access.Principal) ([]store.Member, error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	var list []store.Member
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		list, err = q.ListClubMembers(ctx, p.TenantID)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("list members: %w", err)
	}
	return list, nil
}

// InTargetGroups returns the active members who are in at least one of the groups, each of them once.
// It takes part in the transaction of the caller, so modules can fix who takes part in a process.
func InTargetGroups(ctx context.Context, q *store.Queries, p access.Principal, groups []TargetGroup) ([]store.Member, error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	list, err := q.ListActiveMembersInGroups(ctx, store.ListActiveMembersInGroupsParams{TenantID: p.TenantID, TargetGroups: toStrings(groups)})
	if err != nil {
		return nil, fmt.Errorf("list members in groups: %w", err)
	}
	return list, nil
}

// ByID returns members including inactive ones. It takes part in the transaction of the caller, who has to
// check whether the names and contact data may be shown.
func ByID(ctx context.Context, q *store.Queries, tenantID uuid.UUID, ids []uuid.UUID) ([]store.Member, error) {
	list, err := q.ListClubMembersByID(ctx, store.ListClubMembersByIDParams{TenantID: tenantID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("list members by id: %w", err)
	}
	return list, nil
}

// Input holds the details of a member. With a GuardianName, Email and Phone belong to that parent.
type Input struct {
	FirstName, LastName        string
	Email, Phone, GuardianName string
	TargetGroups               []TargetGroup
	// NoEmail forbids mails to Email. Without it an address may be used.
	NoEmail bool
	// PreferredChannel is empty if no wish is known.
	PreferredChannel channels.Key
}

func (s *Service) Create(ctx context.Context, p access.Principal, in Input) (store.Member, error) {
	if err := requireWrite(p); err != nil {
		return store.Member{}, err
	}
	in, err := normalize(in)
	if err != nil {
		return store.Member{}, err
	}

	var member store.Member
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		member, err = create(ctx, q, p, in, "Mitglied angelegt")
		return err
	})
	return member, err
}

// create expects normalized input.
func create(ctx context.Context, q *store.Queries, p access.Principal, in Input, summary string) (store.Member, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return store.Member{}, fmt.Errorf("generate id: %w", err)
	}
	member, err := q.CreateClubMember(ctx, store.CreateClubMemberParams{
		ID: id, TenantID: p.TenantID, FirstName: in.FirstName, LastName: in.LastName,
		Email: optional(in.Email), Phone: optional(in.Phone), GuardianName: optional(in.GuardianName),
		TargetGroups: toStrings(in.TargetGroups), EmailAllowed: !in.NoEmail, PreferredChannel: optional(string(in.PreferredChannel)),
	})
	if err != nil {
		return store.Member{}, fmt.Errorf("create member: %w", err)
	}
	return member, audit.Record(ctx, q, p, audit.Entry{
		Action: "member.created", EntityType: "member", EntityID: id.String(), Summary: summary,
	})
}

type UpdateInput struct {
	Input
	Active  bool
	Version int64
}

func (s *Service) Update(ctx context.Context, p access.Principal, id uuid.UUID, in UpdateInput) (store.Member, error) {
	if err := requireWrite(p); err != nil {
		return store.Member{}, err
	}
	details, err := normalize(in.Input)
	if err != nil {
		return store.Member{}, err
	}

	var member store.Member
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		before, err := q.LockClubMember(ctx, store.LockClubMemberParams{TenantID: p.TenantID, ID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("Mitglied nicht gefunden.")
		}
		if err != nil {
			return fmt.Errorf("lock member: %w", err)
		}
		changed := changedFields(before, details, in.Active)
		if len(changed) == 0 {
			member = before
			return nil
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}
		member, err = q.UpdateClubMember(ctx, store.UpdateClubMemberParams{
			TenantID: p.TenantID, ID: id, FirstName: details.FirstName, LastName: details.LastName,
			Email: optional(details.Email), Phone: optional(details.Phone), GuardianName: optional(details.GuardianName),
			TargetGroups: toStrings(details.TargetGroups), Active: in.Active,
			EmailAllowed: !details.NoEmail, PreferredChannel: optional(string(details.PreferredChannel)),
		})
		if err != nil {
			return fmt.Errorf("update member: %w", err)
		}
		// Entries can never be deleted, so they name the changed fields but not their personal content.
		return audit.Record(ctx, q, p, audit.Entry{
			Action: "member.updated", EntityType: "member", EntityID: id.String(), Summary: "Mitglied geändert",
			Details: map[string]any{"changedFields": changed},
		})
	})
	return member, err
}

func trim(in Input) Input {
	for _, field := range []*string{&in.FirstName, &in.LastName, &in.Email, &in.Phone, &in.GuardianName} {
		*field = strings.TrimSpace(*field)
	}
	return in
}

func normalize(in Input) (Input, error) {
	in = trim(in)
	if in.FirstName == "" || in.LastName == "" {
		return Input{}, apperr.Invalid("Bitte Vor- und Nachnamen angeben.")
	}
	groups, err := NormalizeTargetGroups(in.TargetGroups)
	if err != nil {
		return Input{}, err
	}
	in.TargetGroups = groups
	if slices.Contains(groups, ActiveYouth) && in.GuardianName == "" {
		return Input{}, apperr.Invalid("Bitte bei aktiven Jugendlichen ein Elternteil angeben. E-Mail und Telefon gehören dann dieser Person.")
	}
	if in.PreferredChannel == channels.Email && (in.Email == "" || in.NoEmail) {
		return Input{}, apperr.Invalid("Wer am liebsten per E-Mail erreicht wird, braucht eine E-Mail-Adresse, an die der Verein schreiben darf.")
	}
	return in, nil
}

// NormalizeTargetGroups returns the groups once each in a fixed order.
func NormalizeTargetGroups(in []TargetGroup) ([]TargetGroup, error) {
	for _, g := range in {
		if !slices.Contains(targetGroups, g) {
			return nil, apperr.Invalid("Unbekannte Zielgruppe.")
		}
	}
	out := make([]TargetGroup, 0, len(in))
	for _, g := range targetGroups {
		if slices.Contains(in, g) {
			out = append(out, g)
		}
	}
	return out, nil
}

func changedFields(before store.Member, in Input, active bool) []string {
	var out []string
	for _, f := range []struct {
		name string
		same bool
	}{
		{"firstName", before.FirstName == in.FirstName},
		{"lastName", before.LastName == in.LastName},
		{"email", value(before.Email) == in.Email},
		{"phone", value(before.Phone) == in.Phone},
		{"guardianName", value(before.GuardianName) == in.GuardianName},
		{"targetGroups", slices.Equal(before.TargetGroups, toStrings(in.TargetGroups))},
		{"emailAllowed", before.EmailAllowed == !in.NoEmail},
		{"preferredChannel", value(before.PreferredChannel) == string(in.PreferredChannel)},
		{"active", before.Active == active},
	} {
		if !f.same {
			out = append(out, f.name)
		}
	}
	return out
}

func toStrings(groups []TargetGroup) []string {
	out := make([]string, 0, len(groups))
	for _, g := range groups {
		out = append(out, string(g))
	}
	return out
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func value(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
