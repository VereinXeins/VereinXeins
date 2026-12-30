package tasks

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const maxSteps = 100

type StepInput struct {
	Title string
	Done  bool
	// Assignment is nil if person, office and due date are to stay as they are.
	Assignment *Assignment
}

type Assignment struct {
	OfficeID, ResponsibleID *int64
	DueDate                 *time.Time
}

func (a Assignment) matches(s store.TasksStep) bool {
	return equal(a.OfficeID, s.OfficeID) && equal(a.ResponsibleID, s.ResponsibleID) && compareDays(a.DueDate, s.DueDate) == 0
}

func (s *Service) AddStep(ctx context.Context, p access.Principal, id uuid.UUID, version int64, in StepInput) (Detail, error) {
	in = in.keepPrivate(p)
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		title, err := stepTitle(in.Title)
		if err != nil {
			return err
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if len(before.Steps) >= maxSteps {
			return apperr.Invalid(fmt.Sprintf("Eine Aufgabe kann höchstens %d Teilschritte haben.", maxSteps))
		}
		var a Assignment
		if in.Assignment != nil {
			a = *in.Assignment
			if err := checkAssignment(ctx, q, p, before.Area, store.TasksStep{}, a); err != nil {
				return err
			}
		}
		stepID, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("generate id: %w", err)
		}
		if err := q.AddTaskStep(ctx, store.AddTaskStepParams{
			ID: stepID, TenantID: p.TenantID, TaskID: id, Title: title, OfficeID: a.OfficeID, ResponsibleID: a.ResponsibleID, DueDate: a.DueDate,
		}); err != nil {
			return saveFailed(err)
		}
		return stepsChanged(ctx, q, p, before, "task.step_added", "Teilschritt ergänzt", stepID)
	})
}

// UpdateStep checks the permission itself, because whoever is in charge of a step may tick it off and nothing else.
func (s *Service) UpdateStep(ctx context.Context, p access.Principal, id, stepID uuid.UUID, version int64, in StepInput) (Detail, error) {
	in = in.keepPrivate(p)
	return s.locked(ctx, p, id, func(q *store.Queries, before Task) error {
		step, err := findStep(before, stepID)
		if err != nil {
			return err
		}
		keeps := in.Assignment == nil || in.Assignment.matches(step.TasksStep)
		if !before.CanEdit && (!step.CanCheck || !keeps || strings.TrimSpace(in.Title) != step.Title) {
			return errNotEditor
		}
		title, err := stepTitle(in.Title)
		if err != nil {
			return err
		}
		done, wasDone := in.Done, step.DoneAt != nil
		if step.Title == title && wasDone == done && keeps {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		params := store.UpdateTaskStepParams{
			TenantID: p.TenantID, ID: stepID, Title: title, DoneAt: step.DoneAt, DoneBy: step.DoneBy,
			OfficeID: step.OfficeID, ResponsibleID: step.ResponsibleID, DueDate: step.DueDate,
		}
		if !keeps {
			a := *in.Assignment
			if err := checkAssignment(ctx, q, p, before.Area, step.TasksStep, a); err != nil {
				return err
			}
			params.OfficeID, params.ResponsibleID, params.DueDate = a.OfficeID, a.ResponsibleID, a.DueDate
		}
		if done && !wasDone {
			now := time.Now()
			params.DoneAt, params.DoneBy = &now, &p.ID
		} else if !done {
			params.DoneAt, params.DoneBy = nil, nil
		}
		if err := q.UpdateTaskStep(ctx, params); err != nil {
			return saveFailed(err)
		}
		action, summary := "task.step_updated", "Teilschritt geändert"
		if done && !wasDone {
			action, summary = "task.step_done", "Teilschritt erledigt"
		} else if !done && wasDone {
			action, summary = "task.step_reopened", "Teilschritt wieder geöffnet"
		}
		if err := stepsChanged(ctx, q, p, before, action, summary, stepID); err != nil {
			return err
		}
		if done && !wasDone && before.Status == string(Open) {
			return setStatus(ctx, q, p, before, InProgress, nil, nil, nil)
		}
		return nil
	})
}

// checkAssignment leaves alone what stays, so a step stays editable after someone has lost access.
func checkAssignment(ctx context.Context, q *store.Queries, p access.Principal, area store.Area, before store.TasksStep, a Assignment) error {
	if a.OfficeID != nil && a.ResponsibleID != nil {
		return apperr.Invalid("Ein Teilschritt bekommt entweder ein Amt oder eine Person.")
	}
	if a.OfficeID != nil && !equal(before.OfficeID, a.OfficeID) {
		if err := checkOffice(ctx, q, p, *a.OfficeID, area.ID); err != nil {
			return err
		}
	}
	if equal(before.ResponsibleID, a.ResponsibleID) {
		return nil
	}
	ok, err := canAllTakeOver(ctx, q, p, area, a.ResponsibleID)
	if err != nil {
		return err
	}
	if !ok {
		return apperr.Invalid("Wer einen Teilschritt übernimmt, braucht Zugang zu diesem Bereich und das Recht, Aufgaben zu lesen.")
	}
	return nil
}

// checkStepOffices keeps an open step from silently staying with an office of the area the task leaves.
func checkStepOffices(ctx context.Context, q *store.Queries, p access.Principal, steps []Step, areaID int64) error {
	offices, err := areas.Offices(ctx, q, p)
	if err != nil {
		return err
	}
	for _, s := range steps {
		if s.DoneAt == nil && s.OfficeID != nil && !officeInArea(offices, *s.OfficeID, areaID) {
			return apperr.Invalid(fmt.Sprintf("Der Teilschritt „%s“ gehört zu einem Amt des bisherigen Bereichs. Bitte ordne ihn zuerst neu zu.", s.Title))
		}
	}
	return nil
}

func (s *Service) OrderSteps(ctx context.Context, p access.Principal, id uuid.UUID, version int64, stepIDs []uuid.UUID) (Detail, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		current := make([]uuid.UUID, 0, len(before.Steps))
		for _, step := range before.Steps {
			current = append(current, step.ID)
		}
		if slices.Equal(current, stepIDs) {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if !sameElements(current, stepIDs) {
			return apperr.Invalid("Die neue Reihenfolge muss alle Teilschritte genau einmal enthalten.")
		}
		if err := q.OrderTaskSteps(ctx, store.OrderTaskStepsParams{TenantID: p.TenantID, TaskID: id, StepIds: stepIDs}); err != nil {
			return fmt.Errorf("order steps: %w", err)
		}
		return touched(ctx, q, p, before, "task.steps_ordered", "Teilschritte umsortiert", nil)
	})
}

func (s *Service) DeleteStep(ctx context.Context, p access.Principal, id, stepID uuid.UUID) (Detail, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		if _, err := findStep(before, stepID); err != nil {
			return err
		}
		if err := q.DeleteTaskStep(ctx, store.DeleteTaskStepParams{TenantID: p.TenantID, ID: stepID}); err != nil {
			return fmt.Errorf("delete step: %w", err)
		}
		return stepsChanged(ctx, q, p, before, "task.step_deleted", "Teilschritt entfernt", stepID)
	})
}

func stepsChanged(ctx context.Context, q *store.Queries, p access.Principal, t Task, action, summary string, stepID uuid.UUID) error {
	return touched(ctx, q, p, t, action, summary, map[string]any{"stepId": stepID})
}

func touched(ctx context.Context, q *store.Queries, p access.Principal, t Task, action, summary string, details map[string]any) error {
	if err := q.TouchTask(ctx, store.TouchTaskParams{TenantID: p.TenantID, ID: t.ID}); err != nil {
		return fmt.Errorf("raise version: %w", err)
	}
	return record(ctx, q, p, t.TasksTask, action, summary, details)
}

func findStep(t Task, id uuid.UUID) (Step, error) {
	i := slices.IndexFunc(t.Steps, func(s Step) bool { return s.ID == id })
	if i < 0 {
		return Step{}, apperr.NotFound("Den Teilschritt gibt es nicht mehr.")
	}
	return t.Steps[i], nil
}

func stepTitle(title string) (string, error) {
	if title = strings.TrimSpace(title); title == "" {
		return "", apperr.Invalid("Bitte den Teilschritt benennen.")
	}
	return title, nil
}

func sameElements(a, b []uuid.UUID) bool {
	sorted := func(ids []uuid.UUID) []uuid.UUID {
		return slices.SortedFunc(slices.Values(ids), func(x, y uuid.UUID) int { return slices.Compare(x[:], y[:]) })
	}
	return slices.Equal(sorted(a), sorted(b))
}
