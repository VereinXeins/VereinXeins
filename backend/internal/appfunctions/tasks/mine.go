package tasks

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Role string

const (
	RoleResponsible Role = "responsible"
	RoleDeputy      Role = "deputy"
	// RoleStep is for who only has steps of the task.
	RoleStep Role = "step"
)

type OwnTask struct {
	Task
	Tenant access.Membership
	Role   Role
	// OwnSteps are the open steps the account should see with the task.
	OwnSteps []Step
	NextDue  *time.Time
	Private  bool
}

// ownTask takes the people of the task apart from t, which does not name them once a task of an office is closed.
func ownTask(userID int64, t Task, c inCharge) (OwnTask, bool) {
	out := OwnTask{Task: t}
	switch {
	case equal(c.responsible, &userID):
		out.Role = RoleResponsible
	case equal(c.deputy, &userID):
		out.Role = RoleDeputy
	}
	if !Status(t.Status).closed() {
		for _, s := range t.Steps {
			unclaimed := s.people == inCharge{} && s.DueDate != nil && out.Role != ""
			if s.DoneAt == nil && (s.people.includes(userID) || unclaimed) {
				out.OwnSteps = append(out.OwnSteps, s)
			}
		}
	}
	if out.Role == "" {
		if len(out.OwnSteps) == 0 {
			return OwnTask{}, false
		}
		out.Role = RoleStep
	} else {
		out.NextDue = t.DueDate
	}
	for _, s := range out.OwnSteps {
		due := s.DueDate
		if due == nil {
			due = t.DueDate
		}
		if compareDays(due, out.NextDue) < 0 {
			out.NextDue = due
		}
	}
	return out, true
}

type MineOptions struct {
	DueFrom, DueTo *time.Time
	// ClosedSince also returns tasks closed on this day or later.
	ClosedSince *time.Time
	// IncludePrivate also returns the tasks in the private space of the account.
	IncludePrivate bool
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
	spaces := a.Memberships
	if opts.IncludePrivate && a.Private != nil {
		spaces = append(slices.Clone(spaces), *a.Private)
	}
	var out []OwnTask
	for _, m := range spaces {
		p, err := a.InWithPrivate(m.TenantID)
		if err != nil {
			return nil, err
		}
		if require(p, PermRead, PermManage) != nil {
			continue
		}
		err = database.InTenantSnapshot(ctx, s.pool, m.TenantID, func(q *store.Queries) error {
			own, err := ownTasks(ctx, q, p, opts)
			for _, t := range own {
				t.Tenant, t.Private = m, p.Private
				out = append(out, t)
			}
			return err
		})
		if err != nil {
			return nil, err
		}
	}
	slices.SortStableFunc(out, func(a, b OwnTask) int {
		if c := compareDays(a.NextDue, b.NextDue); c != 0 {
			return c
		}
		return slices.Index(priorities, Priority(a.Priority)) - slices.Index(priorities, Priority(b.Priority))
	})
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
	list, err := withSteps(ctx, q, p, dir, rows)
	if err != nil {
		return nil, err
	}
	var out []OwnTask
	for _, t := range list {
		own, ok := ownTask(p.ID, t, dir.inCharge(t.OfficeID, t.ResponsibleID, t.DeputyID))
		if ok && opts.dueWithin(own.NextDue) {
			out = append(out, own)
		}
	}
	return out, nil
}
