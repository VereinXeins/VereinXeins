package tasks

import (
	"context"
	"fmt"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// keepPrivate makes the owner responsible in a private space and ignores what only makes sense among several people.
func (in Input) keepPrivate(ctx context.Context, q *store.Queries, p access.Principal) (Input, error) {
	if !p.Private {
		return in, nil
	}
	areaID, err := privateArea(ctx, q, p)
	if err != nil {
		return Input{}, err
	}
	in.AreaID, in.OfficeID, in.ResponsibleID, in.DeputyID = areaID, nil, &p.ID, nil
	return in, nil
}

// keepPrivate leaves a step of a private task without anybody of its own.
func (in StepInput) keepPrivate(p access.Principal) StepInput {
	if p.Private && in.Assignment != nil {
		in.Assignment = &Assignment{DueDate: in.Assignment.DueDate}
	}
	return in
}

// privateArea is the only area of a private space. The interface never names it, so no request has to know it.
func privateArea(ctx context.Context, q *store.Queries, p access.Principal) (int64, error) {
	list, err := areas.All(ctx, q, p)
	if err != nil {
		return 0, fmt.Errorf("list areas: %w", err)
	}
	if len(list) != 1 {
		return 0, fmt.Errorf("private space %s has %d areas", p.TenantID, len(list))
	}
	return list[0].ID, nil
}
