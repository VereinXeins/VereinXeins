// Package tasks is the app function for tasks with a due date, responsible persons, steps and comments.
package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var Manifest = tenantfunctions.Manifest{
	Key:         "tasks",
	Name:        "Aufgaben",
	Description: "Aufgaben mit Frist, Verantwortlichen, Teilschritten und Kommentaren.",
}

type Status string

const (
	Idea       Status = "idea"
	Open       Status = "open"
	InProgress Status = "in_progress"
	Waiting    Status = "waiting"
	Done       Status = "done"
	Discarded  Status = "discarded"
)

func (s Status) closed() bool { return s == Done || s == Discarded }

type Priority string

// priorities starts with the most urgent one.
var priorities = []Priority{"very_important", "important", "normal"}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

type Person struct {
	ID        int64
	Name      string
	HasAccess bool
}

type Office struct {
	ID   int64
	Name string
}

type Step struct {
	store.TasksStep
	Office              *Office
	Responsible, Deputy *Person
	CanCheck            bool
	// people is empty if the step has nobody of its own.
	people inCharge
}

type Task struct {
	store.TasksTask
	Area                store.Area
	Office              *Office
	Responsible, Deputy *Person
	OfficeInCharge      bool
	Steps               []Step
	Labels              []store.ListLabelsOfTasksRow
	CommentCount        int64
	CanEdit             bool
}

func (t Task) stepsDone() (done int, next *string) {
	for _, s := range t.Steps {
		if s.DoneAt != nil {
			done++
		} else if next == nil {
			next = &s.Title
		}
	}
	return done, next
}

type Comment struct {
	store.TasksComment
	Author Person
}

type Detail struct {
	Task
	Comments  []Comment
	CreatedBy Person
	// DoneBy names who finished steps.
	DoneBy map[int64]string
}

// require answers like an unknown address while the app function is off, before it says anything about permissions.
func require(p access.Principal, permissions ...string) error {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return err
	}
	return access.Require(p, permissions...)
}

// List returns the tasks by due date or, with byPosition, in the order of the cards.
func (s *Service) List(ctx context.Context, p access.Principal, includeClosed bool, closedSince *time.Time, byPosition bool) ([]Task, error) {
	if err := require(p, PermRead, PermManage); err != nil {
		return nil, err
	}
	var out []Task
	err := database.InTenantSnapshot(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		dir, err := loadDirectory(ctx, q, p)
		if err != nil {
			return err
		}
		rows, err := q.ListTasks(ctx, store.ListTasksParams{
			TenantID: p.TenantID, AreaIds: dir.areaIDs(), IncludeClosed: includeClosed, ClosedSince: closedSince, ByPosition: byPosition,
		})
		if err != nil {
			return fmt.Errorf("list tasks: %w", err)
		}
		out, err = withSteps(ctx, q, p, dir, rows)
		return err
	})
	return out, err
}

func (s *Service) Get(ctx context.Context, p access.Principal, id uuid.UUID) (Detail, error) {
	if err := require(p, PermRead, PermManage); err != nil {
		return Detail{}, err
	}
	var out Detail
	err := database.InTenantSnapshot(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		row, err := q.GetTask(ctx, store.GetTaskParams{TenantID: p.TenantID, ID: id})
		if err != nil {
			return notFound(err)
		}
		if _, err := visible(ctx, q, p, row); err != nil {
			return err
		}
		out, err = detail(ctx, q, p, row)
		return err
	})
	return out, err
}

// Assignees lists who can be responsible for tasks of the area.
func (s *Service) Assignees(ctx context.Context, p access.Principal, areaID int64) ([]Person, error) {
	if err := require(p, PermRead, PermCreate, PermManage); err != nil {
		return nil, err
	}
	var out []Person
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		area, err := choiceArea(ctx, q, p, areaID)
		if err != nil {
			return err
		}
		people, err := users.Directory(ctx, q, p)
		if err != nil {
			return err
		}
		for _, c := range people {
			if canTakeTasks(c, area) {
				out = append(out, Person{ID: c.ID, Name: c.DisplayName, HasAccess: true})
			}
		}
		return nil
	})
	return out, err
}

type OfficeOption struct {
	Office
	Holder, Deputy *Person
}

// Offices lists the offices of the area, which can be responsible for its tasks, with who holds them.
func (s *Service) Offices(ctx context.Context, p access.Principal, areaID int64) ([]OfficeOption, error) {
	if err := require(p, PermRead, PermCreate, PermManage); err != nil {
		return nil, err
	}
	var out []OfficeOption
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		area, err := choiceArea(ctx, q, p, areaID)
		if err != nil {
			return err
		}
		offices, err := areas.Offices(ctx, q, p)
		if err != nil {
			return err
		}
		people, err := users.Directory(ctx, q, p)
		if err != nil {
			return err
		}
		dir := directory{people: make(map[int64]users.Colleague, len(people))}
		for _, c := range people {
			dir.people[c.ID] = c
		}
		for _, o := range offices {
			if o.AreaID == area.ID {
				out = append(out, OfficeOption{Office: Office{ID: o.ID, Name: o.Name}, Holder: dir.person(o.HolderID, area), Deputy: dir.person(o.DeputyID, area)})
			}
		}
		return nil
	})
	return out, err
}

// choiceArea is the area whose people and offices p may choose from.
func choiceArea(ctx context.Context, q *store.Queries, p access.Principal, areaID int64) (store.Area, error) {
	if p.Private {
		var err error
		if areaID, err = privateArea(ctx, q, p); err != nil {
			return store.Area{}, err
		}
	}
	return access.RequireArea(ctx, q, p, areaID, PermManage)
}

type Input struct {
	Title, Description string
	// AreaID is 0 if the request leaves it out, which only a private space accepts.
	AreaID        int64
	OfficeID      *int64
	ResponsibleID *int64
	DeputyID      *int64
	DueDate       *time.Time
	Priority      Priority
	// Status is for creating only and open if left out.
	Status Status
	// LabelIDs nil leaves the labels as they are.
	LabelIDs []uuid.UUID
}

func (s *Service) Create(ctx context.Context, p access.Principal, in Input) (Detail, error) {
	if err := require(p, PermCreate, PermManage); err != nil {
		return Detail{}, err
	}
	in.LabelIDs = uniqueIDs(in.LabelIDs)
	id, err := uuid.NewV7()
	if err != nil {
		return Detail{}, fmt.Errorf("generate id: %w", err)
	}
	var out Detail
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		in, err := normalize(ctx, q, p, in)
		if err != nil {
			return err
		}
		if err := checkReferences(ctx, q, p, nil, in); err != nil {
			return err
		}
		labels, err := shareLabels(ctx, q, p, in.LabelIDs)
		if err != nil {
			return err
		}
		if len(labels) != len(in.LabelIDs) {
			return errLabelGone
		}
		row, err := q.CreateTask(ctx, store.CreateTaskParams{
			ID: id, TenantID: p.TenantID, AreaID: in.AreaID, OfficeID: in.OfficeID, Title: in.Title, Description: in.Description,
			ResponsibleID: in.ResponsibleID, DeputyID: in.DeputyID, DueDate: in.DueDate, Priority: string(in.Priority), CreatedBy: p.ID, Status: string(cmp.Or(in.Status, Open)),
		})
		if err != nil {
			return saveFailed(err)
		}
		if err := setLabels(ctx, q, p, row.ID, in.LabelIDs); err != nil {
			return err
		}
		if err := record(ctx, q, p, row, "task.created", "Aufgabe angelegt", nil); err != nil {
			return err
		}
		out, err = detail(ctx, q, p, row)
		return err
	})
	return out, err
}

func (s *Service) Update(ctx context.Context, p access.Principal, id uuid.UUID, version int64, in Input) (Detail, error) {
	in.LabelIDs = uniqueIDs(in.LabelIDs)
	var labels []uuid.UUID
	lockRequested := func(q *store.Queries) (err error) {
		labels, err = shareLabels(ctx, q, p, in.LabelIDs)
		return err
	}
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		in, err := normalize(ctx, q, p, in)
		if err != nil {
			return err
		}
		// A closed task of an office names nobody, so whoever saves it cannot send its deputy back.
		if before.OfficeInCharge && Status(before.Status).closed() && equal(before.OfficeID, in.OfficeID) && in.ResponsibleID == nil && in.DeputyID == nil {
			in.DeputyID = before.DeputyID
		}
		changed := changedFields(before.TasksTask, in)
		relabel := in.LabelIDs != nil && !sameLabels(before.Labels, in.LabelIDs)
		if relabel {
			changed = append(changed, "labelIds")
		}
		if len(changed) == 0 {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if err := checkReferences(ctx, q, p, &before.TasksTask, in); err != nil {
			return err
		}
		if before.AreaID != in.AreaID {
			if err := checkStepOffices(ctx, q, p, before.Steps, in.AreaID); err != nil {
				return err
			}
		}
		if err := q.UpdateTask(ctx, store.UpdateTaskParams{
			TenantID: p.TenantID, ID: id, AreaID: in.AreaID, OfficeID: in.OfficeID, Title: in.Title, Description: in.Description,
			ResponsibleID: in.ResponsibleID, DeputyID: in.DeputyID, DueDate: in.DueDate, Priority: string(in.Priority),
		}); err != nil {
			return saveFailed(err)
		}
		if relabel {
			if len(labels) != len(in.LabelIDs) {
				return errLabelGone
			}
			if err := setLabels(ctx, q, p, id, in.LabelIDs); err != nil {
				return err
			}
		}
		after := before.TasksTask
		after.AreaID = in.AreaID
		return record(ctx, q, p, after, "task.updated", "Aufgabe geändert", map[string]any{"changedFields": changed})
	}, lockRequested)
}

type StatusInput struct {
	Status                  Status
	WaitingFor, WaitingWhat string
	// Place nil puts a card with a new status on top and leaves the others where they are.
	Place *Place
}

// Place is a spot in the column of a status: on top, or below the card After.
type Place struct{ After *uuid.UUID }

func (s *Service) SetStatus(ctx context.Context, p access.Principal, id uuid.UUID, version int64, in StatusInput) (Detail, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		var waitingFor, waitingWhat *string
		if in.Status == Waiting {
			waitingFor, waitingWhat = trimmed(in.WaitingFor), trimmed(in.WaitingWhat)
			if waitingFor == nil {
				return apperr.Invalid("Bitte angeben, wer etwas zuliefern muss.")
			}
		}
		if before.Status == string(in.Status) && equal(before.WaitingFor, waitingFor) && equal(before.WaitingWhat, waitingWhat) {
			// Reordering leaves the version alone, so it never gets in the way of edits.
			if in.Place == nil {
				return nil
			}
			moved, err := placeCard(ctx, q, p, before.ID, in.Status, *in.Place, false)
			if err != nil || !moved {
				return err
			}
			return record(ctx, q, p, before.TasksTask, "task.reordered", "Aufgabe umsortiert", nil)
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		return setStatus(ctx, q, p, before, in.Status, waitingFor, waitingWhat, in.Place)
	})
}

// AddComment is open to everyone who can see the task. It leaves the version alone, so it never gets in the way of edits.
func (s *Service) AddComment(ctx context.Context, p access.Principal, id uuid.UUID, text string) (Detail, error) {
	return s.locked(ctx, p, id, func(q *store.Queries, t Task) error {
		text := strings.TrimSpace(text)
		if text == "" {
			return apperr.Invalid("Bitte einen Kommentar eingeben.")
		}
		commentID, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("generate id: %w", err)
		}
		if err := q.AddTaskComment(ctx, store.AddTaskCommentParams{ID: commentID, TenantID: p.TenantID, TaskID: id, AuthorID: p.ID, Text: text}); err != nil {
			return fmt.Errorf("add comment: %w", err)
		}
		return record(ctx, q, p, t.TasksTask, "task.commented", "Aufgabe kommentiert", nil)
	})
}

// change is for those who may edit the task.
func (s *Service) change(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, before Task) error, first ...func(*store.Queries) error) (Detail, error) {
	return s.locked(ctx, p, id, func(q *store.Queries, before Task) error {
		if !before.CanEdit {
			return errNotEditor
		}
		return apply(q, before)
	}, first...)
}

var errNotEditor = apperr.Forbidden("Diese Aufgabe können nur Verantwortliche, Vertretung, die Person, die sie angelegt hat, und wer alle Aufgaben verwalten darf, bearbeiten. Du kannst sie kommentieren.")

// locked keeps the task in its area until apply is done, so nobody writes to a task that just moved out of reach.
// first runs before the task is locked.
func (s *Service) locked(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, before Task) error, first ...func(*store.Queries) error) (Detail, error) {
	if err := require(p, PermRead, PermManage); err != nil {
		return Detail{}, err
	}
	var out Detail
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		for _, f := range first {
			if err := f(q); err != nil {
				return err
			}
		}
		row, err := q.LockTask(ctx, store.LockTaskParams{TenantID: p.TenantID, ID: id})
		if err != nil {
			return notFound(err)
		}
		before, err := visible(ctx, q, p, row)
		if err != nil {
			return err
		}
		if err := apply(q, before); err != nil {
			return err
		}
		if row, err = q.GetTask(ctx, store.GetTaskParams{TenantID: p.TenantID, ID: id}); err != nil {
			return fmt.Errorf("reload task: %w", err)
		}
		out, err = detail(ctx, q, p, row)
		return err
	})
	return out, err
}

func setStatus(ctx context.Context, q *store.Queries, p access.Principal, before Task, to Status, waitingFor, waitingWhat *string, at *Place) error {
	var closedAt *time.Time
	if to.closed() {
		now := time.Now()
		closedAt = &now
	}
	if err := q.SetTaskStatus(ctx, store.SetTaskStatusParams{
		TenantID: p.TenantID, ID: before.ID, Status: string(to), WaitingFor: waitingFor, WaitingWhat: waitingWhat, ClosedAt: closedAt,
	}); err != nil {
		return fmt.Errorf("set status: %w", err)
	}
	entered := before.Status != string(to)
	if at == nil && entered {
		at = &Place{}
	}
	if at != nil {
		if _, err := placeCard(ctx, q, p, before.ID, to, *at, entered); err != nil {
			return err
		}
	}
	return record(ctx, q, p, before.TasksTask, "task.status_changed", "Status einer Aufgabe geändert", map[string]any{"before": before.Status, "after": to})
}

// placeCard reports whether the card moved. entered says that the card is new in the column.
func placeCard(ctx context.Context, q *store.Queries, p access.Principal, id uuid.UUID, status Status, at Place, entered bool) (bool, error) {
	if !entered && equal(at.After, &id) {
		return false, nil
	}
	readable, err := readableAreas(ctx, q, p)
	if err != nil {
		return false, err
	}
	areaIDs := make([]int64, 0, len(readable))
	for _, a := range readable {
		areaIDs = append(areaIDs, a.ID)
	}
	if err := q.LockTaskOrder(ctx, p.TenantID.String()); err != nil {
		return false, fmt.Errorf("lock order: %w", err)
	}
	n, err := q.PlaceTask(ctx, store.PlaceTaskParams{
		TenantID: p.TenantID, ID: id, Status: string(status), AfterID: at.After, AreaIds: areaIDs, Moved: entered,
	})
	if err != nil {
		return false, fmt.Errorf("place task: %w", err)
	}
	return n > 0, nil
}

// checkReferences leaves alone what an edit does not touch, so a task stays editable after someone has lost access.
func checkReferences(ctx context.Context, q *store.Queries, p access.Principal, before *store.TasksTask, in Input) error {
	moved := before == nil || before.AreaID != in.AreaID
	area, err := access.RequireArea(ctx, q, p, in.AreaID, PermManage)
	if err != nil {
		return err
	}
	if moved && !area.Active {
		return apperr.Invalid("Der Bereich ist deaktiviert und kann keine Aufgaben bekommen.")
	}
	if in.OfficeID != nil {
		if err := checkOffice(ctx, q, p, *in.OfficeID, in.AreaID); err != nil {
			return err
		}
	}
	var added []*int64
	if moved || !equal(before.ResponsibleID, in.ResponsibleID) {
		added = append(added, in.ResponsibleID)
	}
	if moved || !equal(before.DeputyID, in.DeputyID) {
		added = append(added, in.DeputyID)
	}
	ok, err := canAllTakeOver(ctx, q, p, area, added...)
	if err != nil {
		return err
	}
	if !ok {
		return apperr.Invalid("Verantwortliche und Vertretung brauchen Zugang zu diesem Bereich und das Recht, Aufgaben zu lesen.")
	}
	return nil
}

func officeInArea(offices []store.ListTenantOfficesRow, officeID, areaID int64) bool {
	return slices.ContainsFunc(offices, func(o store.ListTenantOfficesRow) bool { return o.ID == officeID && o.AreaID == areaID })
}

func checkOffice(ctx context.Context, q *store.Queries, p access.Principal, officeID, areaID int64) error {
	offices, err := areas.Offices(ctx, q, p)
	if err != nil {
		return err
	}
	if !officeInArea(offices, officeID, areaID) {
		return apperr.Invalid("Das Amt gibt es in diesem Bereich nicht.")
	}
	return nil
}

func canAllTakeOver(ctx context.Context, q *store.Queries, p access.Principal, area store.Area, ids ...*int64) (bool, error) {
	people, err := users.Directory(ctx, q, p)
	if err != nil {
		return false, err
	}
	for _, id := range ids {
		if id != nil && !slices.ContainsFunc(people, func(c users.Colleague) bool { return c.ID == *id && canTakeTasks(c, area) }) {
			return false, nil
		}
	}
	return true, nil
}

func normalize(ctx context.Context, q *store.Queries, p access.Principal, in Input) (Input, error) {
	in, err := in.keepPrivate(ctx, q, p)
	if err != nil {
		return Input{}, err
	}
	in.Title, in.Description = strings.TrimSpace(in.Title), strings.TrimSpace(in.Description)
	if in.Title == "" {
		return Input{}, apperr.Invalid("Bitte einen Titel angeben.")
	}
	if in.AreaID == 0 {
		return Input{}, apperr.Invalid("Bitte einen Bereich wählen.")
	}
	if in.ResponsibleID != nil && equal(in.ResponsibleID, in.DeputyID) {
		return Input{}, apperr.Invalid("Verantwortliche Person und Vertretung müssen verschieden sein.")
	}
	return in, nil
}

func changedFields(before store.TasksTask, in Input) []string {
	var out []string
	for _, f := range []struct {
		name string
		same bool
	}{
		{"title", before.Title == in.Title},
		{"description", before.Description == in.Description},
		{"areaId", before.AreaID == in.AreaID},
		{"officeId", equal(before.OfficeID, in.OfficeID)},
		{"responsibleId", equal(before.ResponsibleID, in.ResponsibleID)},
		{"deputyId", equal(before.DeputyID, in.DeputyID)},
		{"dueDate", compareDays(before.DueDate, in.DueDate) == 0},
		{"priority", before.Priority == string(in.Priority)},
	} {
		if !f.same {
			out = append(out, f.name)
		}
	}
	return out
}

// compareDays puts a missing day last.
func compareDays(a, b *time.Time) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	}
	return a.Compare(*b)
}

func equal[T comparable](a, b *T) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func trimmed(s string) *string {
	if s = strings.TrimSpace(s); s == "" {
		return nil
	}
	return &s
}

// record leaves out titles and texts, because they may name persons and entries can never be deleted.
func record(ctx context.Context, q *store.Queries, p access.Principal, t store.TasksTask, action, summary string, details map[string]any) error {
	return audit.Record(ctx, q, p, audit.Entry{Action: action, EntityType: "task", EntityID: t.ID.String(), AreaID: &t.AreaID, Summary: summary, Details: details})
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound("Aufgabe nicht gefunden.")
	}
	return fmt.Errorf("get task: %w", err)
}

// saveFailed handles an office that was deleted after it had been checked. Nothing else a task refers to can be deleted.
func saveFailed(err error) error {
	if database.IsForeignKeyViolation(err) {
		return apperr.Invalid("Das Amt gibt es in diesem Bereich nicht.")
	}
	return fmt.Errorf("save task: %w", err)
}
