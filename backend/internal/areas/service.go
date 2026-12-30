package areas

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

// List returns the areas shown in the area overview. Who manages areas also sees inactive ones to reactivate them.
func (s *Service) List(ctx context.Context, p access.Principal) ([]store.Area, error) {
	var list []store.Area
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		list, err = Listed(ctx, q, p)
		return err
	})
	return list, err
}

// Assignable lists every area by name, also inactive ones, for admins who assign them to accounts.
func (s *Service) Assignable(ctx context.Context, p access.Principal) ([]store.Area, error) {
	if err := access.RequireAdmin(p); err != nil {
		return nil, err
	}
	var list []store.Area
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		list, err = All(ctx, q, p)
		return err
	})
	return list, err
}

// All returns every area of the tenant of p, also inactive ones, for callers that have checked what p may see.
func All(ctx context.Context, q *store.Queries, p access.Principal) ([]store.Area, error) {
	return q.ListAreas(ctx, p.TenantID)
}

// Listed returns the areas whose offices p may open: the assigned active ones, or all of them, also inactive,
// for who manages areas. It takes part in the transaction of the caller.
func Listed(ctx context.Context, q *store.Queries, p access.Principal) (list []store.Area, err error) {
	if p.Has(PermManage) {
		list, err = q.ListAreas(ctx, p.TenantID)
	} else {
		list, err = access.AssignedAreas(ctx, q, p)
	}
	if err != nil {
		return nil, fmt.Errorf("list areas: %w", err)
	}
	return list, nil
}

// OfficeNames lists the offices of all areas. It takes part in the transaction of the caller, who has to
// check whether they may be shown.
func OfficeNames(ctx context.Context, q *store.Queries, p access.Principal) ([]store.ListOfficeNamesRow, error) {
	list, err := q.ListOfficeNames(ctx, p.TenantID)
	if err != nil {
		return nil, fmt.Errorf("list office names: %w", err)
	}
	return list, nil
}

type TenantOverview struct {
	Membership access.Membership
	Areas      []store.Area
	Offices    []store.ListOfficesOfUserRow
}

// Overview reads one tenant after the other, because a transaction can only see one.
func (s *Service) Overview(ctx context.Context, a access.Account) ([]TenantOverview, error) {
	out := make([]TenantOverview, 0, len(a.Memberships))
	for _, m := range a.Memberships {
		p, err := a.In(m.TenantID)
		if err != nil {
			return nil, err
		}
		entry := TenantOverview{Membership: m}
		err = database.InTenant(ctx, s.pool, m.TenantID, func(q *store.Queries) (err error) {
			if p.Has(PermManage) {
				entry.Areas, err = q.ListActiveAreas(ctx, p.TenantID)
			} else {
				entry.Areas, err = access.AssignedAreas(ctx, q, p)
			}
			if err != nil {
				return err
			}
			entry.Offices, err = q.ListOfficesOfUser(ctx, store.ListOfficesOfUserParams{TenantID: m.TenantID, UserID: a.ID})
			return err
		})
		if err != nil {
			return nil, fmt.Errorf("overview of tenant: %w", err)
		}
		out = append(out, entry)
	}
	return out, nil
}

type AreaInput struct {
	Name   string
	Active bool
	// Version is the one the edit is based on. Creating ignores it.
	Version int64
}

func (s *Service) Create(ctx context.Context, p access.Principal, in AreaInput) (store.Area, error) {
	if err := access.Require(p, PermManage); err != nil {
		return store.Area{}, err
	}
	name, err := validateArea(in)
	if err != nil {
		return store.Area{}, err
	}

	var area store.Area
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		area, err = q.CreateArea(ctx, store.CreateAreaParams{TenantID: p.TenantID, Name: name})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Ein Bereich mit diesem Namen existiert bereits.")
		}
		if err != nil {
			return fmt.Errorf("create area: %w", err)
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "area.created",
			EntityType: "area",
			EntityID:   audit.ID(area.ID),
			AreaID:     &area.ID,
			Summary:    fmt.Sprintf("Bereich %q angelegt", area.Name),
		})
	})
	return area, err
}

func (s *Service) Update(ctx context.Context, p access.Principal, id int64, in AreaInput) (store.Area, error) {
	if err := access.Require(p, PermManage); err != nil {
		return store.Area{}, err
	}
	name, err := validateArea(in)
	if err != nil {
		return store.Area{}, err
	}

	var area store.Area
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		before, err := q.LockArea(ctx, store.LockAreaParams{TenantID: p.TenantID, ID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("Bereich nicht gefunden.")
		}
		if err != nil {
			return fmt.Errorf("lock area: %w", err)
		}
		if before.Name == name && before.Active == in.Active {
			area = before
			return nil
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}

		area, err = q.UpdateArea(ctx, store.UpdateAreaParams{TenantID: p.TenantID, ID: id, Name: name, Active: in.Active})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Ein Bereich mit diesem Namen existiert bereits.")
		}
		if err != nil {
			return fmt.Errorf("update area: %w", err)
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "area.updated",
			EntityType: "area",
			EntityID:   audit.ID(area.ID),
			AreaID:     &area.ID,
			Summary:    fmt.Sprintf("Bereich %q geändert", area.Name),
			Details: map[string]any{
				"before": map[string]any{"name": before.Name, "active": before.Active},
				"after":  map[string]any{"name": area.Name, "active": area.Active},
			},
		})
	})
	return area, err
}

func validateArea(in AreaInput) (string, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return "", apperr.Invalid("Bitte einen Namen angeben.")
	}
	return name, nil
}

type Office struct {
	ID      int64
	Version int64
	AreaID  int64
	Name    string
	Holder  *Person
	Deputy  *Person
}

type Person struct {
	ID          int64
	DisplayName string
}

// Holders lists who can hold an office: every active account, by name only.
func (s *Service) Holders(ctx context.Context, p access.Principal) ([]Person, error) {
	if err := access.Require(p, PermManage); err != nil {
		return nil, err
	}
	var out []Person
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		rows, err := q.ListMemberNames(ctx, p.TenantID)
		if err != nil {
			return fmt.Errorf("list member names: %w", err)
		}
		for _, r := range rows {
			if r.Active {
				out = append(out, Person{ID: r.ID, DisplayName: r.DisplayName})
			}
		}
		return nil
	})
	return out, err
}

func (s *Service) ListOffices(ctx context.Context, p access.Principal, areaID int64) ([]Office, error) {
	var rows []store.ListOfficesRow
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		_, err := access.RequireArea(ctx, q, p, areaID, PermManage)
		if err != nil {
			return err
		}
		if rows, err = q.ListOffices(ctx, store.ListOfficesParams{TenantID: p.TenantID, AreaID: areaID}); err != nil {
			return fmt.Errorf("list offices: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	out := make([]Office, 0, len(rows))
	for _, r := range rows {
		out = append(out, officeFromRow(store.GetOfficeRow(r)))
	}
	return out, nil
}

type OfficeInput struct {
	Name     string
	HolderID *int64
	DeputyID *int64
	// Version is the one the edit is based on. Creating ignores it.
	Version int64
}

func (s *Service) CreateOffice(ctx context.Context, p access.Principal, areaID int64, in OfficeInput) (Office, error) {
	if err := access.Require(p, PermManage); err != nil {
		return Office{}, err
	}
	name := strings.TrimSpace(in.Name)

	var office Office
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		area, err := access.RequireArea(ctx, q, p, areaID, PermManage)
		if err != nil {
			return err
		}
		if err := validateOffice(ctx, q, p, name, in); err != nil {
			return err
		}
		id, err := q.CreateOffice(ctx, store.CreateOfficeParams{TenantID: p.TenantID, AreaID: areaID, Name: name, HolderID: in.HolderID, DeputyID: in.DeputyID})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Dieses Amt gibt es in dem Bereich bereits.")
		}
		if err != nil {
			return fmt.Errorf("create office: %w", err)
		}
		if office, err = getOffice(ctx, q, p, id); err != nil {
			return err
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "office.created",
			EntityType: "office",
			EntityID:   audit.ID(id),
			AreaID:     &areaID,
			Summary:    fmt.Sprintf("Amt %q in %q angelegt", name, area.Name),
			Details:    officeDetails(office),
		})
	})
	return office, err
}

func (s *Service) UpdateOffice(ctx context.Context, p access.Principal, id int64, in OfficeInput) (Office, error) {
	if err := access.Require(p, PermManage); err != nil {
		return Office{}, err
	}
	name := strings.TrimSpace(in.Name)

	var office Office
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := validateOffice(ctx, q, p, name, in); err != nil {
			return err
		}
		before, err := lockOffice(ctx, q, p, id)
		if err != nil {
			return err
		}
		if before.Name == name && samePerson(before.Holder, in.HolderID) && samePerson(before.Deputy, in.DeputyID) {
			office = before
			return nil
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}
		err = q.UpdateOffice(ctx, store.UpdateOfficeParams{TenantID: p.TenantID, ID: id, Name: name, HolderID: in.HolderID, DeputyID: in.DeputyID})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Dieses Amt gibt es in dem Bereich bereits.")
		}
		if err != nil {
			return fmt.Errorf("update office: %w", err)
		}
		if office, err = getOffice(ctx, q, p, id); err != nil {
			return err
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "office.updated",
			EntityType: "office",
			EntityID:   audit.ID(id),
			AreaID:     &office.AreaID,
			Summary:    fmt.Sprintf("Amt %q geändert", office.Name),
			Details:    map[string]any{"before": officeDetails(before), "after": officeDetails(office)},
		})
	})
	return office, err
}

func (s *Service) DeleteOffice(ctx context.Context, p access.Principal, id int64) error {
	if err := access.Require(p, PermManage); err != nil {
		return err
	}
	return database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		office, err := lockOffice(ctx, q, p, id)
		if err != nil {
			return err
		}
		err = q.DeleteOffice(ctx, store.DeleteOfficeParams{TenantID: p.TenantID, ID: id})
		if database.IsForeignKeyViolation(err) {
			return apperr.Conflict("Das Amt wird noch verwendet, zum Beispiel in einer Aufgabe, und lässt sich deshalb nicht löschen.")
		}
		if err != nil {
			return fmt.Errorf("delete office: %w", err)
		}
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "office.deleted",
			EntityType: "office",
			EntityID:   audit.ID(id),
			AreaID:     &office.AreaID,
			Summary:    fmt.Sprintf("Amt %q gelöscht", office.Name),
			Details:    officeDetails(office),
		})
	})
}

// RemoveFromOffices vacates every office the account holds or deputises in the tenant. It runs in the caller's
// transaction, which must already have locked the membership; otherwise a parallel assignment could slip through.
func RemoveFromOffices(ctx context.Context, q *store.Queries, p access.Principal, userID int64) error {
	ids, err := q.LockOfficesOfUser(ctx, store.LockOfficesOfUserParams{TenantID: p.TenantID, UserID: userID})
	if err != nil {
		return fmt.Errorf("lock offices of user: %w", err)
	}
	for _, id := range ids {
		before, err := getOffice(ctx, q, p, id)
		if err != nil {
			return err
		}
		if err := q.RemoveUserFromOffice(ctx, store.RemoveUserFromOfficeParams{TenantID: p.TenantID, ID: id, UserID: userID}); err != nil {
			return fmt.Errorf("remove user from office: %w", err)
		}
		after, err := getOffice(ctx, q, p, id)
		if err != nil {
			return err
		}
		err = audit.Record(ctx, q, p, audit.Entry{
			Action:     "office.updated",
			EntityType: "office",
			EntityID:   audit.ID(id),
			AreaID:     &after.AreaID,
			Summary:    fmt.Sprintf("Amt %q geändert, weil ein Konto deaktiviert wurde", after.Name),
			Details:    map[string]any{"before": officeDetails(before), "after": officeDetails(after)},
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// validateOffice locks the memberships of the assigned persons so that they cannot be deactivated before the
// assignment is committed. Memberships are always locked before offices, and in ascending order, to avoid deadlocks.
func validateOffice(ctx context.Context, q *store.Queries, p access.Principal, name string, in OfficeInput) error {
	if name == "" {
		return apperr.Invalid("Bitte einen Namen für das Amt angeben.")
	}
	if in.HolderID != nil && in.DeputyID != nil && *in.HolderID == *in.DeputyID {
		return apperr.Invalid("Inhaber und Vertretung müssen verschiedene Personen sein.")
	}
	var personIDs []int64
	for _, id := range []*int64{in.HolderID, in.DeputyID} {
		if id != nil {
			personIDs = append(personIDs, *id)
		}
	}
	slices.Sort(personIDs)
	for _, id := range personIDs {
		active, err := q.LockMembership(ctx, store.LockMembershipParams{TenantID: p.TenantID, UserID: id})
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !active) {
			return apperr.Invalid("Inhaber oder Vertretung hat in diesem Verein kein aktives Konto.")
		}
		if err != nil {
			return fmt.Errorf("lock membership: %w", err)
		}
	}
	return nil
}

func samePerson(p *Person, id *int64) bool {
	if p == nil || id == nil {
		return p == nil && id == nil
	}
	return p.ID == *id
}

// lockOffice reads the office only after the lock is granted, so changes committed while waiting are included.
func lockOffice(ctx context.Context, q *store.Queries, p access.Principal, id int64) (Office, error) {
	if _, err := q.LockOffice(ctx, store.LockOfficeParams{TenantID: p.TenantID, ID: id}); errors.Is(err, pgx.ErrNoRows) {
		return Office{}, apperr.NotFound("Amt nicht gefunden.")
	} else if err != nil {
		return Office{}, fmt.Errorf("lock office: %w", err)
	}
	return getOffice(ctx, q, p, id)
}

func getOffice(ctx context.Context, q *store.Queries, p access.Principal, id int64) (Office, error) {
	row, err := q.GetOffice(ctx, store.GetOfficeParams{TenantID: p.TenantID, ID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return Office{}, apperr.NotFound("Amt nicht gefunden.")
	}
	if err != nil {
		return Office{}, fmt.Errorf("get office: %w", err)
	}
	return officeFromRow(row), nil
}

func officeFromRow(r store.GetOfficeRow) Office {
	o := Office{ID: r.ID, Version: r.Version, AreaID: r.AreaID, Name: r.Name}
	if r.HolderID != nil && r.HolderName != nil {
		o.Holder = &Person{ID: *r.HolderID, DisplayName: *r.HolderName}
	}
	if r.DeputyID != nil && r.DeputyName != nil {
		o.Deputy = &Person{ID: *r.DeputyID, DisplayName: *r.DeputyName}
	}
	return o
}

func officeDetails(o Office) map[string]any {
	d := map[string]any{"name": o.Name}
	if o.Holder != nil {
		d["holderId"] = o.Holder.ID
	}
	if o.Deputy != nil {
		d["deputyId"] = o.Deputy.ID
	}
	return d
}
