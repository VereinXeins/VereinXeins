package tasks

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Role string

const (
	RoleResponsible Role = "responsible"
	RoleDeputy      Role = "deputy"
)

type OwnTask struct {
	Task
	Tenant access.Membership
	Role   Role
}

type MineOptions struct {
	DueFrom, DueTo *time.Time
	// ClosedSince also returns tasks closed on this day or later.
	ClosedSince *time.Time
}

func (o MineOptions) dueWithin(due *time.Time) bool {
	if o.DueFrom != nil && (due == nil || due.Before(*o.DueFrom)) {
		return false
	}
	return o.DueTo == nil || due != nil && !due.After(*o.DueTo)
}

// Mine reads one tenant after the other, because a transaction can only see one.
func (s *Service) Mine(ctx context.Context, a access.Account, opts MineOptions) ([]OwnTask, error) {
	if opts.DueFrom != nil && opts.DueTo != nil && opts.DueTo.Before(*opts.DueFrom) {
		return nil, apperr.Invalid("Das Ende des Zeitraums liegt vor dem Anfang.")
	}
	var out []OwnTask
	for _, m := range a.Memberships {
		p, err := a.In(m.TenantID)
		if err != nil {
			return nil, err
		}
		if require(p, PermRead, PermManage) != nil {
			continue
		}
		err = database.InTenantSnapshot(ctx, s.pool, m.TenantID, func(q *store.Queries) error {
			own, err := ownTasks(ctx, q, p, opts)
			for _, t := range own {
				t.Tenant = m
				out = append(out, t)
			}
			return err
		})
		if err != nil {
			return nil, err
		}
	}
	slices.SortStableFunc(out, func(a, b OwnTask) int { return compareUrgency(a.TasksTask, b.TasksTask) })
	return out, nil
}

func ownTasks(ctx context.Context, q *store.Queries, p access.Principal, opts MineOptions) ([]OwnTask, error) {
	dir, err := loadDirectory(ctx, q, p)
	if err != nil {
		return nil, err
	}
	dir.dropInactiveAreas()
	rows, err := q.ListTasks(ctx, store.ListTasksParams{TenantID: p.TenantID, AreaIds: dir.areaIDs(), ClosedSince: opts.ClosedSince})
	if err != nil {
		return nil, fmt.Errorf("list tasks: %w", err)
	}
	var own []store.TasksTask
	roles := map[uuid.UUID]Role{}
	for _, row := range rows {
		c := dir.inCharge(row.OfficeID, row.ResponsibleID, row.DeputyID)
		role := RoleResponsible
		if !equal(c.responsible, &p.ID) {
			if !equal(c.deputy, &p.ID) {
				continue
			}
			role = RoleDeputy
		}
		if opts.dueWithin(row.DueDate) {
			own, roles[row.ID] = append(own, row), role
		}
	}
	list, err := withSteps(ctx, q, p, dir, own)
	if err != nil {
		return nil, err
	}
	out := make([]OwnTask, 0, len(list))
	for _, t := range list {
		out = append(out, OwnTask{Task: t, Role: roles[t.ID]})
	}
	return out, nil
}
