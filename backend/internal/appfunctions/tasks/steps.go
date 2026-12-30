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
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const maxSteps = 100

func (s *Service) AddStep(ctx context.Context, p access.Principal, id uuid.UUID, version int64, title string) (Detail, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		title, err := stepTitle(title)
		if err != nil {
			return err
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if len(before.Steps) >= maxSteps {
			return apperr.Invalid(fmt.Sprintf("Eine Aufgabe kann höchstens %d Teilschritte haben.", maxSteps))
		}
		stepID, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("generate id: %w", err)
		}
		if err := q.AddTaskStep(ctx, store.AddTaskStepParams{ID: stepID, TenantID: p.TenantID, TaskID: id, Title: title}); err != nil {
			return fmt.Errorf("add step: %w", err)
		}
		return stepsChanged(ctx, q, p, before, "task.step_added", "Teilschritt ergänzt", stepID)
	})
}

func (s *Service) UpdateStep(ctx context.Context, p access.Principal, id, stepID uuid.UUID, version int64, title string, done bool) (Detail, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Task) error {
		title, err := stepTitle(title)
		if err != nil {
			return err
		}
		step, err := findStep(before, stepID)
		if err != nil {
			return err
		}
		wasDone := step.DoneAt != nil
		if step.Title == title && wasDone == done {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		params := store.UpdateTaskStepParams{TenantID: p.TenantID, ID: stepID, Title: title, DoneAt: step.DoneAt, DoneBy: step.DoneBy}
		if done && !wasDone {
			now := time.Now()
			params.DoneAt, params.DoneBy = &now, &p.ID
		} else if !done {
			params.DoneAt, params.DoneBy = nil, nil
		}
		if err := q.UpdateTaskStep(ctx, params); err != nil {
			return fmt.Errorf("update step: %w", err)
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
			return setStatus(ctx, q, p, before, InProgress, nil, nil)
		}
		return nil
	})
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

func findStep(t Task, id uuid.UUID) (store.TasksStep, error) {
	i := slices.IndexFunc(t.Steps, func(s store.TasksStep) bool { return s.ID == id })
	if i < 0 {
		return store.TasksStep{}, apperr.NotFound("Den Teilschritt gibt es nicht mehr.")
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
