package tasks

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

// directory resolves what tasks refer to in the core. Its areas are the ones the caller may read.
type directory struct {
	areas   map[int64]store.Area
	offices map[int64]store.ListTenantOfficesRow
	people  map[int64]users.Colleague
}

func loadDirectory(ctx context.Context, q *store.Queries, p access.Principal) (directory, error) {
	dir := directory{areas: map[int64]store.Area{}, offices: map[int64]store.ListTenantOfficesRow{}, people: map[int64]users.Colleague{}}
	readable, err := readableAreas(ctx, q, p)
	if err != nil {
		return directory{}, err
	}
	for _, a := range readable {
		dir.areas[a.ID] = a
	}
	offices, err := areas.Offices(ctx, q, p)
	if err != nil {
		return directory{}, err
	}
	for _, o := range offices {
		dir.offices[o.ID] = o
	}
	people, err := users.Directory(ctx, q, p)
	if err != nil {
		return directory{}, err
	}
	for _, c := range people {
		dir.people[c.ID] = c
	}
	return dir, nil
}

func (d directory) areaIDs() []int64 {
	out := make([]int64, 0, len(d.areas))
	for id := range d.areas {
		out = append(out, id)
	}
	return out
}

func (d directory) dropInactiveAreas() {
	for id, a := range d.areas {
		if !a.Active {
			delete(d.areas, id)
		}
	}
}

// readableAreas are the assigned active areas, or all of them, also inactive, for who manages all tasks.
func readableAreas(ctx context.Context, q *store.Queries, p access.Principal) ([]store.Area, error) {
	var out []store.Area
	var err error
	if p.Has(PermManage) {
		out, err = areas.All(ctx, q, p)
	} else {
		out, err = access.AssignedAreas(ctx, q, p)
	}
	if err != nil {
		return nil, fmt.Errorf("list areas: %w", err)
	}
	return out, nil
}

func (d directory) person(id *int64, area store.Area) *Person {
	if id == nil {
		return nil
	}
	c := d.people[*id]
	return &Person{ID: *id, Name: c.DisplayName, HasAccess: canTakeTasks(c, area)}
}

// task expects a row of an area the caller may read.
func (d directory) task(p access.Principal, row store.TasksTask) Task {
	area := d.areas[row.AreaID]
	c := d.inCharge(row.OfficeID, row.ResponsibleID, row.DeputyID)
	t := Task{
		TasksTask: row, Area: area, OfficeInCharge: c.viaOffice,
		CanEdit: p.Has(PermManage) || row.CreatedBy == p.ID || c.includes(p.ID),
	}
	// Naming today's holder on a closed task would credit the successor with it.
	if !c.viaOffice || !Status(row.Status).closed() {
		t.Responsible, t.Deputy = d.person(c.responsible, area), d.person(c.deputy, area)
	}
	t.Office = d.office(row.OfficeID)
	return t
}

func (d directory) office(id *int64) *Office {
	if id == nil {
		return nil
	}
	return &Office{ID: *id, Name: d.offices[*id].Name}
}

func (d directory) step(p access.Principal, t Task, row store.TasksStep) Step {
	c := d.inCharge(row.OfficeID, row.ResponsibleID, nil)
	s := Step{TasksStep: row, Office: d.office(row.OfficeID)}
	closed := Status(t.Status).closed()
	if !c.viaOffice || !closed {
		s.Responsible, s.Deputy = d.person(c.responsible, t.Area), d.person(c.deputy, t.Area)
	}
	// Without anybody who can see it, a step falls to the people of the task.
	if s.Responsible != nil && s.Responsible.HasAccess || s.Deputy != nil && s.Deputy.HasAccess {
		s.people = c
	}
	s.CanCheck = t.CanEdit || !closed && s.people.includes(p.ID) && (row.DoneAt == nil || equal(row.DoneBy, &p.ID))
	return s
}

// visible hides tasks in areas without access, as if they did not exist.
func visible(ctx context.Context, q *store.Queries, p access.Principal, row store.TasksTask) (Task, error) {
	dir, err := loadDirectory(ctx, q, p)
	if err != nil {
		return Task{}, err
	}
	if _, ok := dir.areas[row.AreaID]; !ok {
		return Task{}, notFound(pgx.ErrNoRows)
	}
	list, err := withSteps(ctx, q, p, dir, []store.TasksTask{row})
	if err != nil {
		return Task{}, err
	}
	return list[0], nil
}

func withSteps(ctx context.Context, q *store.Queries, p access.Principal, dir directory, rows []store.TasksTask) ([]Task, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	steps, err := q.ListTaskSteps(ctx, store.ListTaskStepsParams{TenantID: p.TenantID, TaskIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list steps: %w", err)
	}
	stepsOf := map[uuid.UUID][]store.TasksStep{}
	for _, s := range steps {
		stepsOf[s.TaskID] = append(stepsOf[s.TaskID], s)
	}
	counts, err := q.CountTaskComments(ctx, store.CountTaskCommentsParams{TenantID: p.TenantID, TaskIds: ids})
	if err != nil {
		return nil, fmt.Errorf("count comments: %w", err)
	}
	commentsOf := map[uuid.UUID]int64{}
	for _, c := range counts {
		commentsOf[c.TaskID] = c.Comments
	}

	labels, err := q.ListLabelsOfTasks(ctx, store.ListLabelsOfTasksParams{TenantID: p.TenantID, TaskIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list labels: %w", err)
	}
	labelsOf := map[uuid.UUID][]store.ListLabelsOfTasksRow{}
	for _, l := range labels {
		labelsOf[l.TaskID] = append(labelsOf[l.TaskID], l)
	}

	out := make([]Task, 0, len(rows))
	for _, r := range rows {
		t := dir.task(p, r)
		t.CommentCount = commentsOf[r.ID]
		t.Labels = labelsOf[r.ID]
		for _, s := range stepsOf[r.ID] {
			t.Steps = append(t.Steps, dir.step(p, t, s))
		}
		out = append(out, t)
	}
	return out, nil
}

func detail(ctx context.Context, q *store.Queries, p access.Principal, row store.TasksTask) (Detail, error) {
	dir, err := loadDirectory(ctx, q, p)
	if err != nil {
		return Detail{}, err
	}
	list, err := withSteps(ctx, q, p, dir, []store.TasksTask{row})
	if err != nil {
		return Detail{}, err
	}
	comments, err := q.ListTaskComments(ctx, store.ListTaskCommentsParams{TenantID: p.TenantID, TaskID: row.ID})
	if err != nil {
		return Detail{}, fmt.Errorf("list comments: %w", err)
	}
	out := Detail{Task: list[0], CreatedBy: *dir.person(&row.CreatedBy, list[0].Area), DoneBy: map[int64]string{}}
	for _, c := range comments {
		out.Comments = append(out.Comments, Comment{TasksComment: c, Author: *dir.person(&c.AuthorID, list[0].Area)})
	}
	for _, s := range out.Steps {
		if s.DoneBy != nil {
			out.DoneBy[*s.DoneBy] = dir.people[*s.DoneBy].DisplayName
		}
	}
	return out, nil
}
