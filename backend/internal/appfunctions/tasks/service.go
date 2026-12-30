// Package tasks is the app function for tasks with a due date, responsible persons, steps and comments.
package tasks

import (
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

type Task struct {
	store.TasksTask
	Area                store.Area
	Office              *Office
	Responsible, Deputy *Person
	Steps               []store.TasksStep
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

func (s *Service) List(ctx context.Context, p access.Principal, includeClosed bool) ([]Task, error) {
	if err := require(p, PermRead, PermManage); err != nil {
		return nil, err
	}
	var out []Task
	err := database.InTenantSnapshot(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		dir, err := loadDirectory(ctx, q, p)
		if err != nil {
			return err
		}
		rows, err := q.ListTasks(ctx, store.ListTasksParams{TenantID: p.TenantID, AreaIds: dir.areaIDs(), IncludeClosed: includeClosed})
		if err != nil {
			return fmt.Errorf("list tasks: %w", err)
		}
		out, err = withSteps(ctx, q, p, dir, rows)
		return err
	})
	return out, err
}

type OwnTask struct {
	Task
	Tenant access.Membership
}

// Mine reads one tenant after the other, because a transaction can only see one.
func (s *Service) Mine(ctx context.Context, a access.Account, dueFrom, dueTo *time.Time) ([]OwnTask, error) {
	if dueFrom != nil && dueTo != nil && dueTo.Before(*dueFrom) {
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
			dir, err := loadDirectory(ctx, q, p)
			if err != nil {
				return err
			}
			dir.dropInactiveAreas()
			rows, err := q.ListOpenTasksOfPerson(ctx, store.ListOpenTasksOfPersonParams{
				TenantID: p.TenantID, AreaIds: dir.areaIDs(), UserID: p.ID, DueFrom: dueFrom, DueTo: dueTo,
			})
			if err != nil {
				return fmt.Errorf("list open tasks of person: %w", err)
			}
			list, err := withSteps(ctx, q, p, dir, rows)
			for _, t := range list {
				out = append(out, OwnTask{Task: t, Tenant: m})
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
	if err := require(p, PermCreate, PermManage); err != nil {
		return nil, err
	}
	var out []Person
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		area, err := access.RequireArea(ctx, q, p, areaID, PermManage)
		if err != nil {
			return err
		}
		people, err := users.Directory(ctx, q, p)
		if err != nil {
			return err
		}
		for _, c := range people {
			if c.CanAccess(area, PermManage) {
				out = append(out, Person{ID: c.ID, Name: c.DisplayName, HasAccess: true})
			}
		}
		return nil
	})
	return out, err
}

type Input struct {
	Title, Description string
	AreaID             int64
	OfficeID           *int64
	ResponsibleID      *int64
	DeputyID           *int64
	DueDate            *time.Time
	Priority           Priority
}

func (s *Service) Create(ctx context.Context, p access.Principal, in Input) (Detail, error) {
	if err := require(p, PermCreate, PermManage); err != nil {
		return Detail{}, err
	}
	in, err := normalize(in)
	if err != nil {
		return Detail{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Detail{}, fmt.Errorf("generate id: %w", err)
	}
	var out Detail
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := checkReferences(ctx, q, p, nil, in); err != nil {
			return err
		}
		row, err := q.CreateTask(ctx, store.CreateTaskParams{
			ID: id, TenantID: p.TenantID, AreaID: in.AreaID, OfficeID: in.OfficeID, Title: in.Title, Description: in.Description,
			ResponsibleID: in.ResponsibleID, DeputyID: in.DeputyID, DueDate: in.DueDate, Priority: string(in.Priority), CreatedBy: p.ID,
		})
		if err != nil {
			return saveFailed(err)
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
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		in, err := normalize(in)
		if err != nil {
			return err
		}
		changed := changedFields(before.TasksTask, in)
		if len(changed) == 0 {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if err := checkReferences(ctx, q, p, &before.TasksTask, in); err != nil {
			return err
		}
		if err := q.UpdateTask(ctx, store.UpdateTaskParams{
			TenantID: p.TenantID, ID: id, AreaID: in.AreaID, OfficeID: in.OfficeID, Title: in.Title, Description: in.Description,
			ResponsibleID: in.ResponsibleID, DeputyID: in.DeputyID, DueDate: in.DueDate, Priority: string(in.Priority),
		}); err != nil {
			return saveFailed(err)
		}
		after := before.TasksTask
		after.AreaID = in.AreaID
		return record(ctx, q, p, after, "task.updated", "Aufgabe geändert", map[string]any{"changedFields": changed})
	})
}

type StatusInput struct {
	Status                  Status
	WaitingFor, WaitingWhat string
}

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
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		return setStatus(ctx, q, p, before, in.Status, waitingFor, waitingWhat)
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
func (s *Service) change(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, before Task) error) (Detail, error) {
	return s.locked(ctx, p, id, func(q *store.Queries, before Task) error {
		if !before.CanEdit {
			return apperr.Forbidden("Diese Aufgabe können nur Verantwortliche, Vertretung, die Person, die sie angelegt hat, und wer alle Aufgaben verwalten darf, bearbeiten. Du kannst sie kommentieren.")
		}
		return apply(q, before)
	})
}

// locked keeps the task in its area until apply is done, so nobody writes to a task that just moved out of reach.
func (s *Service) locked(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, before Task) error) (Detail, error) {
	if err := require(p, PermRead, PermManage); err != nil {
		return Detail{}, err
	}
	var out Detail
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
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

func setStatus(ctx context.Context, q *store.Queries, p access.Principal, before Task, to Status, waitingFor, waitingWhat *string) error {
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
	return record(ctx, q, p, before.TasksTask, "task.status_changed", "Status einer Aufgabe geändert", map[string]any{"before": before.Status, "after": to})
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
		offices, err := areas.OfficeNames(ctx, q, p)
		if err != nil {
			return err
		}
		if !slices.ContainsFunc(offices, func(o store.ListOfficeNamesRow) bool { return o.ID == *in.OfficeID && o.AreaID == in.AreaID }) {
			return apperr.Invalid("Das Amt gibt es in diesem Bereich nicht.")
		}
	}
	people, err := users.Directory(ctx, q, p)
	if err != nil {
		return err
	}
	canTakeOver := func(id *int64) bool {
		return id == nil || slices.ContainsFunc(people, func(c users.Colleague) bool { return c.ID == *id && c.CanAccess(area, PermManage) })
	}
	keepsResponsible := !moved && equal(before.ResponsibleID, in.ResponsibleID)
	keepsDeputy := !moved && equal(before.DeputyID, in.DeputyID)
	if (!keepsResponsible && !canTakeOver(in.ResponsibleID)) || (!keepsDeputy && !canTakeOver(in.DeputyID)) {
		return apperr.Invalid("Verantwortliche und Vertretung brauchen Zugang zu diesem Bereich.")
	}
	return nil
}

func normalize(in Input) (Input, error) {
	in.Title, in.Description = strings.TrimSpace(in.Title), strings.TrimSpace(in.Description)
	if in.Title == "" {
		return Input{}, apperr.Invalid("Bitte einen Titel angeben.")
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

func compareUrgency(a, b store.TasksTask) int {
	if c := compareDays(a.DueDate, b.DueDate); c != 0 {
		return c
	}
	return slices.Index(priorities, Priority(a.Priority)) - slices.Index(priorities, Priority(b.Priority))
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
