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

type Kind string

const (
	KindClub     Kind = "club"
	KindDistrict Kind = "district"
)

func (k Kind) Valid() bool { return k == KindClub || k == KindDistrict }

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

// List returns the areas shown in the area overview. Admins also see inactive areas so they can reactivate them.
func (s *Service) List(ctx context.Context, p access.Principal) ([]store.Area, error) {
	q := store.New(s.pool)
	if p.IsAdmin() {
		return q.ListAreas(ctx)
	}
	return q.ListActiveAreasForUser(ctx, p.ID)
}

type AreaInput struct {
	Name   string
	Kind   Kind
	Active bool
}

func (s *Service) Create(ctx context.Context, p access.Principal, in AreaInput) (store.Area, error) {
	if err := access.RequireAdmin(p); err != nil {
		return store.Area{}, err
	}
	name, err := validateArea(in)
	if err != nil {
		return store.Area{}, err
	}

	var area store.Area
	err = database.InTx(ctx, s.pool, func(q *store.Queries) error {
		area, err = q.CreateArea(ctx, store.CreateAreaParams{Name: name, Kind: string(in.Kind)})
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
			Details:    map[string]any{"kind": area.Kind},
		})
	})
	return area, err
}

func (s *Service) Update(ctx context.Context, p access.Principal, id int64, in AreaInput) (store.Area, error) {
	if err := access.RequireAdmin(p); err != nil {
		return store.Area{}, err
	}
	name, err := validateArea(in)
	if err != nil {
		return store.Area{}, err
	}

	var area store.Area
	err = database.InTx(ctx, s.pool, func(q *store.Queries) error {
		before, err := q.LockArea(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("Bereich nicht gefunden.")
		}
		if err != nil {
			return fmt.Errorf("lock area: %w", err)
		}
		if before.Name == name && before.Kind == string(in.Kind) && before.Active == in.Active {
			area = before
			return nil
		}

		area, err = q.UpdateArea(ctx, store.UpdateAreaParams{ID: id, Name: name, Kind: string(in.Kind), Active: in.Active})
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
				"before": map[string]any{"name": before.Name, "kind": before.Kind, "active": before.Active},
				"after":  map[string]any{"name": area.Name, "kind": area.Kind, "active": area.Active},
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
	if !in.Kind.Valid() {
		return "", apperr.Invalid("Unbekannte Art des Bereichs.")
	}
	return name, nil
}

type Office struct {
	ID     int64
	AreaID int64
	Name   string
	Holder *Person
	Deputy *Person
}

type Person struct {
	ID          int64
	DisplayName string
}

func (s *Service) ListOffices(ctx context.Context, p access.Principal, areaID int64) ([]Office, error) {
	q := store.New(s.pool)
	if _, err := access.RequireArea(ctx, q, p, areaID); err != nil {
		return nil, err
	}
	rows, err := q.ListOffices(ctx, areaID)
	if err != nil {
		return nil, fmt.Errorf("list offices: %w", err)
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
}

func (s *Service) CreateOffice(ctx context.Context, p access.Principal, areaID int64, in OfficeInput) (Office, error) {
	if err := access.RequireAdmin(p); err != nil {
		return Office{}, err
	}
	name := strings.TrimSpace(in.Name)

	var office Office
	err := database.InTx(ctx, s.pool, func(q *store.Queries) error {
		area, err := access.RequireArea(ctx, q, p, areaID)
		if err != nil {
			return err
		}
		if err := validateOffice(ctx, q, name, in); err != nil {
			return err
		}
		id, err := q.CreateOffice(ctx, store.CreateOfficeParams{AreaID: areaID, Name: name, HolderID: in.HolderID, DeputyID: in.DeputyID})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Dieses Amt gibt es in dem Bereich bereits.")
		}
		if err != nil {
			return fmt.Errorf("create office: %w", err)
		}
		if office, err = getOffice(ctx, q, id); err != nil {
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
	if err := access.RequireAdmin(p); err != nil {
		return Office{}, err
	}
	name := strings.TrimSpace(in.Name)

	var office Office
	err := database.InTx(ctx, s.pool, func(q *store.Queries) error {
		if err := validateOffice(ctx, q, name, in); err != nil {
			return err
		}
		before, err := lockOffice(ctx, q, id)
		if err != nil {
			return err
		}
		if before.Name == name && samePerson(before.Holder, in.HolderID) && samePerson(before.Deputy, in.DeputyID) {
			office = before
			return nil
		}
		err = q.UpdateOffice(ctx, store.UpdateOfficeParams{ID: id, Name: name, HolderID: in.HolderID, DeputyID: in.DeputyID})
		if database.IsUniqueViolation(err) {
			return apperr.Conflict("Dieses Amt gibt es in dem Bereich bereits.")
		}
		if err != nil {
			return fmt.Errorf("update office: %w", err)
		}
		if office, err = getOffice(ctx, q, id); err != nil {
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
	if err := access.RequireAdmin(p); err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, func(q *store.Queries) error {
		office, err := lockOffice(ctx, q, id)
		if err != nil {
			return err
		}
		if err := q.DeleteOffice(ctx, id); err != nil {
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

// RemoveFromOffices vacates every office the account holds or deputises. It runs in the caller's transaction,
// which must already have locked the account; otherwise a parallel assignment could slip through.
func RemoveFromOffices(ctx context.Context, q *store.Queries, p access.Principal, userID int64) error {
	ids, err := q.LockOfficesOfUser(ctx, userID)
	if err != nil {
		return fmt.Errorf("lock offices of user: %w", err)
	}
	for _, id := range ids {
		before, err := getOffice(ctx, q, id)
		if err != nil {
			return err
		}
		if err := q.RemoveUserFromOffice(ctx, store.RemoveUserFromOfficeParams{ID: id, UserID: userID}); err != nil {
			return fmt.Errorf("remove user from office: %w", err)
		}
		after, err := getOffice(ctx, q, id)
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

// validateOffice locks the assigned accounts so that they cannot be deactivated before the assignment is committed.
// Accounts are always locked before offices, and in ascending order, to avoid deadlocks.
func validateOffice(ctx context.Context, q *store.Queries, name string, in OfficeInput) error {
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
		u, err := q.LockUser(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !u.Active) {
			return apperr.Invalid("Inhaber oder Vertretung ist kein aktives Konto.")
		}
		if err != nil {
			return fmt.Errorf("lock user: %w", err)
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
func lockOffice(ctx context.Context, q *store.Queries, id int64) (Office, error) {
	if _, err := q.LockOffice(ctx, id); errors.Is(err, pgx.ErrNoRows) {
		return Office{}, apperr.NotFound("Amt nicht gefunden.")
	} else if err != nil {
		return Office{}, fmt.Errorf("lock office: %w", err)
	}
	return getOffice(ctx, q, id)
}

func getOffice(ctx context.Context, q *store.Queries, id int64) (Office, error) {
	row, err := q.GetOffice(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Office{}, apperr.NotFound("Amt nicht gefunden.")
	}
	if err != nil {
		return Office{}, fmt.Errorf("get office: %w", err)
	}
	return officeFromRow(row), nil
}

func officeFromRow(r store.GetOfficeRow) Office {
	o := Office{ID: r.ID, AreaID: r.AreaID, Name: r.Name}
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
