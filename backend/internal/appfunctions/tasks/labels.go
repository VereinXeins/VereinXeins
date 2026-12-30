package tasks

import (
	"bytes"
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Label = store.ListTaskLabelsRow

var (
	errLabelNotFound = apperr.NotFound("Label nicht gefunden.")
	errLabelGone     = apperr.Invalid("Ein Label gibt es nicht mehr. Bitte die Seite neu laden.")
)

func (s *Service) Labels(ctx context.Context, p access.Principal) ([]Label, error) {
	if err := require(p, PermRead, PermManage, PermLabels); err != nil {
		return nil, err
	}
	var out []Label
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		out, err = q.ListTaskLabels(ctx, store.ListTaskLabelsParams{TenantID: p.TenantID})
		return err
	})
	return out, err
}

func (s *Service) CreateLabel(ctx context.Context, p access.Principal, name string) (Label, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return Label{}, fmt.Errorf("generate id: %w", err)
	}
	return s.manageLabel(ctx, p, func(q *store.Queries) (uuid.UUID, error) {
		name, err := labelName(name)
		if err != nil {
			return id, err
		}
		if err := q.CreateTaskLabel(ctx, store.CreateTaskLabelParams{ID: id, TenantID: p.TenantID, Name: name}); err != nil {
			return id, labelSaveFailed(err)
		}
		return id, recordLabel(ctx, q, p, id, "task_label.created", "Label angelegt", nil)
	})
}

func (s *Service) RenameLabel(ctx context.Context, p access.Principal, id uuid.UUID, version int64, name string) (Label, error) {
	return s.manageLabel(ctx, p, func(q *store.Queries) (uuid.UUID, error) {
		name, err := labelName(name)
		if err != nil {
			return id, err
		}
		locked, err := lockLabels(ctx, q, p, id)
		if err != nil {
			return id, err
		}
		before, ok := locked[id]
		switch {
		case !ok:
			return id, errLabelNotFound
		case before.Name == name:
			return id, nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return id, err
		}
		if err := q.RenameTaskLabel(ctx, store.RenameTaskLabelParams{TenantID: p.TenantID, ID: id, Name: name}); err != nil {
			return id, labelSaveFailed(err)
		}
		return id, recordLabel(ctx, q, p, id, "task_label.updated", "Label umbenannt", nil)
	})
}

// MergeLabel returns the label that stays. Like DeleteLabel it reaches into areas the caller cannot see.
func (s *Service) MergeLabel(ctx context.Context, p access.Principal, id uuid.UUID, version int64, intoID uuid.UUID) (Label, error) {
	return s.manageLabel(ctx, p, func(q *store.Queries) (uuid.UUID, error) {
		if id == intoID {
			return intoID, apperr.Invalid("Ein Label lässt sich nicht mit sich selbst zusammenführen.")
		}
		locked, err := lockLabels(ctx, q, p, id, intoID)
		if err != nil {
			return intoID, err
		}
		before, ok := locked[id]
		if !ok {
			return intoID, errLabelNotFound
		}
		if _, ok := locked[intoID]; !ok {
			return intoID, errLabelGone
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return intoID, err
		}
		n, err := removeLabel(ctx, q, p, id, &intoID)
		if err != nil {
			return intoID, err
		}
		return intoID, recordLabel(ctx, q, p, id, "task_label.merged", "Label zusammengeführt", map[string]any{"tasks": n, "intoId": intoID})
	})
}

func (s *Service) DeleteLabel(ctx context.Context, p access.Principal, id uuid.UUID) error {
	if err := require(p, PermLabels); err != nil {
		return err
	}
	return database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		locked, err := lockLabels(ctx, q, p, id)
		if err != nil {
			return err
		}
		if _, ok := locked[id]; !ok {
			return errLabelNotFound
		}
		n, err := removeLabel(ctx, q, p, id, nil)
		if err != nil {
			return err
		}
		return recordLabel(ctx, q, p, id, "task_label.deleted", "Label gelöscht", map[string]any{"tasks": n})
	})
}

// manageLabel answers with the label that apply names.
func (s *Service) manageLabel(ctx context.Context, p access.Principal, apply func(q *store.Queries) (uuid.UUID, error)) (Label, error) {
	if err := require(p, PermLabels); err != nil {
		return Label{}, err
	}
	var out Label
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		id, err := apply(q)
		if err != nil {
			return err
		}
		rows, err := q.ListTaskLabels(ctx, store.ListTaskLabelsParams{TenantID: p.TenantID, ID: &id})
		if err != nil {
			return fmt.Errorf("reload label: %w", err)
		}
		if len(rows) != 1 {
			return fmt.Errorf("reload label: %d rows", len(rows))
		}
		out = rows[0]
		return nil
	})
	return out, err
}

func lockLabels(ctx context.Context, q *store.Queries, p access.Principal, ids ...uuid.UUID) (map[uuid.UUID]store.TasksLabel, error) {
	rows, err := q.LockTaskLabels(ctx, store.LockTaskLabelsParams{TenantID: p.TenantID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("lock labels: %w", err)
	}
	out := map[uuid.UUID]store.TasksLabel{}
	for _, r := range rows {
		out[r.ID] = r
	}
	return out, nil
}

// removeLabel takes the locked label off its tasks, gives them into if set, and returns how many there were.
func removeLabel(ctx context.Context, q *store.Queries, p access.Principal, id uuid.UUID, into *uuid.UUID) (int, error) {
	if err := q.LockLabelledTasks(ctx, store.LockLabelledTasksParams{TenantID: p.TenantID, LabelID: id}); err != nil {
		return 0, fmt.Errorf("lock tasks: %w", err)
	}
	tasks, err := q.ListLabelledTasks(ctx, store.ListLabelledTasksParams{TenantID: p.TenantID, LabelID: id})
	if err != nil {
		return 0, fmt.Errorf("list tasks of label: %w", err)
	}
	if err := q.TouchTasks(ctx, store.TouchTasksParams{TenantID: p.TenantID, Ids: tasks}); err != nil {
		return 0, fmt.Errorf("raise task versions: %w", err)
	}
	if into != nil {
		if err := q.CopyTaskLabel(ctx, store.CopyTaskLabelParams{TenantID: p.TenantID, LabelID: id, IntoID: *into}); err != nil {
			return 0, fmt.Errorf("move tasks to label: %w", err)
		}
	}
	if err := q.RemoveTaskLabel(ctx, store.RemoveTaskLabelParams{TenantID: p.TenantID, LabelID: id}); err != nil {
		return 0, fmt.Errorf("remove label from tasks: %w", err)
	}
	if err := q.DeleteTaskLabel(ctx, store.DeleteTaskLabelParams{TenantID: p.TenantID, ID: id}); err != nil {
		return 0, fmt.Errorf("delete label: %w", err)
	}
	return len(tasks), nil
}

// uniqueIDs keeps nil apart from empty, which removes all labels.
func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	out := slices.Clone(ids)
	slices.SortFunc(out, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	return slices.Compact(out)
}

// shareLabels has to run before the task is locked, see the query.
func shareLabels(ctx context.Context, q *store.Queries, p access.Principal, ids []uuid.UUID) ([]uuid.UUID, error) {
	found, err := q.ShareTaskLabels(ctx, store.ShareTaskLabelsParams{TenantID: p.TenantID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("lock labels: %w", err)
	}
	return found, nil
}

func setLabels(ctx context.Context, q *store.Queries, p access.Principal, taskID uuid.UUID, ids []uuid.UUID) error {
	if err := q.ClearLabelsOfTask(ctx, store.ClearLabelsOfTaskParams{TenantID: p.TenantID, TaskID: taskID}); err != nil {
		return fmt.Errorf("clear labels: %w", err)
	}
	if err := q.AddLabelsToTask(ctx, store.AddLabelsToTaskParams{TenantID: p.TenantID, TaskID: taskID, LabelIds: ids}); err != nil {
		return fmt.Errorf("set labels: %w", err)
	}
	return nil
}

// sameLabels expects ids without duplicates.
func sameLabels(before []store.ListLabelsOfTasksRow, ids []uuid.UUID) bool {
	return len(before) == len(ids) && !slices.ContainsFunc(before, func(l store.ListLabelsOfTasksRow) bool { return !slices.Contains(ids, l.ID) })
}

func labelName(name string) (string, error) {
	if name = strings.TrimSpace(name); name == "" {
		return "", apperr.Invalid("Bitte einen Namen angeben.")
	}
	return name, nil
}

func labelSaveFailed(err error) error {
	if database.IsUniqueViolation(err) {
		return apperr.Conflict("Ein Label mit diesem Namen existiert bereits.")
	}
	return fmt.Errorf("save label: %w", err)
}

// recordLabel leaves out the name for the same reason as record.
func recordLabel(ctx context.Context, q *store.Queries, p access.Principal, id uuid.UUID, action, summary string, details map[string]any) error {
	return audit.Record(ctx, q, p, audit.Entry{Action: action, EntityType: "task_label", EntityID: id.String(), Summary: summary, Details: details})
}
