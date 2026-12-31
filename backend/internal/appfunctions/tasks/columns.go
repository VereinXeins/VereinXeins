package tasks

import (
	"cmp"
	"context"
	"fmt"
	"slices"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// standardColumns are the columns of the board in the order a tenant has not changed.
var standardColumns = []Status{Idea, Open, InProgress, Waiting, Done}

type Column struct {
	Status Status
	// Name is nil for the standard name.
	Name *string
	// Version is 0 for a column that was never changed.
	Version int64
}

type ColumnVersion struct {
	Status  Status
	Version int64
}

func (s *Service) Columns(ctx context.Context, p access.Principal) ([]Column, error) {
	if err := require(p, PermRead, PermManage); err != nil {
		return nil, err
	}
	var out []Column
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		out, err = columns(ctx, q, p)
		return err
	})
	return out, err
}

func (s *Service) RenameColumn(ctx context.Context, p access.Principal, status Status, version int64, name string) (Column, error) {
	if err := require(p, PermLabels); err != nil {
		return Column{}, err
	}
	name, err := labelName(name)
	if err != nil {
		return Column{}, err
	}
	var out Column
	err = s.changeColumns(ctx, p, func(q *store.Queries, before []Column) error {
		out = before[slices.IndexFunc(before, func(c Column) bool { return c.Status == status })]
		if equal(out.Name, &name) {
			return nil
		}
		if err := apperr.CheckVersion(out.Version, version); err != nil {
			return err
		}
		if err := q.SaveTaskColumnName(ctx, store.SaveTaskColumnNameParams{TenantID: p.TenantID, Status: string(status), Name: &name}); err != nil {
			return fmt.Errorf("save column: %w", err)
		}
		out.Name, out.Version = &name, out.Version+1
		// The name is left out for the same reason as in record.
		return audit.Record(ctx, q, p, audit.Entry{Action: "task_column.renamed", EntityType: "task_column", EntityID: string(status), Summary: "Spalte umbenannt"})
	})
	return out, err
}

// OrderColumns takes all columns in their new order, each with the version the order is based on.
func (s *Service) OrderColumns(ctx context.Context, p access.Principal, order []ColumnVersion) ([]Column, error) {
	if err := require(p, PermLabels); err != nil {
		return nil, err
	}
	for _, status := range standardColumns {
		if !slices.ContainsFunc(order, func(c ColumnVersion) bool { return c.Status == status }) || len(order) != len(standardColumns) {
			return nil, apperr.Invalid("Bitte jede Spalte genau einmal angeben.")
		}
	}
	var out []Column
	err := s.changeColumns(ctx, p, func(q *store.Queries, before []Column) (err error) {
		out = before
		if slices.EqualFunc(before, order, func(c Column, o ColumnVersion) bool { return c.Status == o.Status }) {
			return nil
		}
		for _, c := range before {
			i := slices.IndexFunc(order, func(o ColumnVersion) bool { return o.Status == c.Status })
			if err := apperr.CheckVersion(c.Version, order[i].Version); err != nil {
				return err
			}
		}
		for i, o := range order {
			position := int32(i)
			if err := q.SaveTaskColumnPosition(ctx, store.SaveTaskColumnPositionParams{TenantID: p.TenantID, Status: string(o.Status), Position: &position}); err != nil {
				return fmt.Errorf("save column: %w", err)
			}
		}
		if err := audit.Record(ctx, q, p, audit.Entry{Action: "task_columns.reordered", EntityType: "task_column", EntityID: p.TenantID.String(), Summary: "Spalten umsortiert"}); err != nil {
			return err
		}
		out, err = columns(ctx, q, p)
		return err
	})
	return out, err
}

// changeColumns locks, because a column without a row cannot be locked itself.
func (s *Service) changeColumns(ctx context.Context, p access.Principal, apply func(q *store.Queries, before []Column) error) error {
	return database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := q.LockTaskOrder(ctx, p.TenantID.String()); err != nil {
			return fmt.Errorf("lock columns: %w", err)
		}
		before, err := columns(ctx, q, p)
		if err != nil {
			return err
		}
		return apply(q, before)
	})
}

// columns returns all columns in the order of the board.
func columns(ctx context.Context, q *store.Queries, p access.Principal) ([]Column, error) {
	rows, err := q.ListTaskColumns(ctx, p.TenantID)
	if err != nil {
		return nil, fmt.Errorf("list columns: %w", err)
	}
	out, position := make([]Column, len(standardColumns)), map[Status]int32{}
	for i, status := range standardColumns {
		out[i], position[status] = Column{Status: status}, int32(i)
	}
	for _, r := range rows {
		i := slices.Index(standardColumns, Status(r.Status))
		out[i].Name, out[i].Version = r.Name, r.Version
		if r.Position != nil {
			position[Status(r.Status)] = *r.Position
		}
	}
	slices.SortStableFunc(out, func(a, b Column) int { return cmp.Compare(position[a.Status], position[b.Status]) })
	return out, nil
}
