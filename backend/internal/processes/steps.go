package processes

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const (
	stepOpen    = "open"
	stepDone    = "done"
	stepSkipped = "skipped"
)

type Action string

const (
	Claim    Action = "claim"
	Release  Action = "release"
	Complete Action = "complete"
	Skip     Action = "skip"
	Reopen   Action = "reopen"
)

// RunStep is a step of a run as the caller sees it.
type RunStep struct {
	store.ProcessesStep
	// ResultFields are asked when the step is completed. Result is nil until then and for steps that ask nothing.
	ResultFields []Field
	Result       map[string]any
	// assigned is true if the step belongs to the caller.
	assigned bool
	CanAct   bool
	// WaitingFor has the titles of open steps that come first.
	WaitingFor    []string
	ChecksOwnWork bool
	// builtOn is true if a later step that needs this one is already closed.
	builtOn bool
}

func (s RunStep) open() bool { return s.State == stepOpen }

func (s RunStep) claimedBy(p access.Principal) bool {
	return s.open() && s.ClaimedBy != nil && *s.ClaimedBy == p.ID
}

func (s RunStep) CanReopen() bool { return s.CanAct && !s.open() && !s.builtOn }

func stepsFor(p access.Principal, run store.ProcessesRun, rows []store.ProcessesStep) ([]RunStep, error) {
	out := make([]RunStep, 0, len(rows))
	for _, row := range rows {
		s := RunStep{ProcessesStep: row, assigned: run.ResponsibleID == p.ID}
		if err := json.Unmarshal(row.ResultFields, &s.ResultFields); err != nil {
			return nil, fmt.Errorf("read result fields of step %s: %w", row.ID, err)
		}
		// A release that knows no results reopens a step without removing its result.
		if row.Result != nil && row.State == stepDone {
			if err := json.Unmarshal(row.Result, &s.Result); err != nil {
				return nil, fmt.Errorf("read result of step %s: %w", row.ID, err)
			}
		}
		if row.Department != nil {
			s.assigned = p.HasDepartment(access.Department(*row.Department))
		}
		s.CanAct = s.assigned && run.State == string(Running)
		for _, other := range rows {
			if slices.Contains(row.AfterSteps, other.Key) && other.State == stepOpen {
				s.WaitingFor = append(s.WaitingFor, other.Title)
			}
			if slices.Contains(other.AfterSteps, row.Key) && other.State != stepOpen {
				s.builtOn = true
			}
			if row.ChecksStep != nil && *row.ChecksStep == other.Key && other.ClosedBy != nil && *other.ClosedBy == p.ID {
				s.ChecksOwnWork = true
			}
		}
		out = append(out, s)
	}
	return out, nil
}

// OwnStep is a step that is waiting for the caller, with the run and tenant it belongs to.
type OwnStep struct {
	RunStep
	Run    Run
	Tenant access.Membership
}

// Mine has the steps the account can do now in all its tenants, except those somebody else has taken over.
func (s *Service) Mine(ctx context.Context, a access.Account) ([]OwnStep, error) {
	var out []OwnStep
	for _, m := range a.Memberships {
		p, err := a.In(m.TenantID)
		if err != nil {
			return nil, err
		}
		if access.RequireAppFunction(p, Manifest.Key) != nil {
			continue
		}
		runs, err := s.List(ctx, p, false)
		if err != nil {
			return nil, err
		}
		for _, run := range runs {
			for _, step := range run.Steps {
				if step.CanAct && step.open() && len(step.WaitingFor) == 0 && !step.ChecksOwnWork && (step.ClaimedBy == nil || step.claimedBy(p)) {
					out = append(out, OwnStep{RunStep: step, Run: run, Tenant: m})
				}
			}
		}
	}
	slices.SortStableFunc(out, func(a, b OwnStep) int { return compareDue(a.DueDate, b.DueDate) })
	return out, nil
}

// NextStep is the most urgent step that somebody can do now.
func (r Run) NextStep() *RunStep {
	var next *RunStep
	for i, s := range r.Steps {
		if s.open() && len(s.WaitingFor) == 0 && (next == nil || compareDue(s.DueDate, next.DueDate) < 0) {
			next = &r.Steps[i]
		}
	}
	return next
}

// compareDue puts steps without a due date last.
func compareDue(a, b *time.Time) int {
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

// Act takes the result only with Complete.
func (s *Service) Act(ctx context.Context, p access.Principal, runID, stepID uuid.UUID, version int64, action Action, result map[string]any) (Run, error) {
	if result != nil && action != Complete {
		return Run{}, apperr.Invalid("Ein Ergebnis gehört nur zum Erledigen eines Schritts.")
	}
	return s.locked(ctx, p, runID, func(q *store.Queries, run Run) (*change, error) {
		i := slices.IndexFunc(run.Steps, func(s RunStep) bool { return s.ID == stepID })
		if i < 0 {
			return nil, apperr.NotFound("Schritt nicht gefunden.")
		}
		step := run.Steps[i]
		if !step.assigned {
			if step.Department == nil {
				return nil, apperr.Forbidden("Diesen Schritt erledigt die verantwortliche Person.")
			}
			return nil, apperr.Forbidden("Diesen Schritt erledigt das zuständige Ressort.")
		}
		if action == Claim && step.claimedBy(p) {
			return nil, nil
		}
		if err := checkEditable(run, version); err != nil {
			return nil, err
		}
		done, err := act(ctx, q, p, step, action, result, run.Available)
		if done != nil {
			done.details = map[string]any{"step": step.Key}
		}
		return done, err
	})
}

func act(ctx context.Context, q *store.Queries, p access.Principal, s RunStep, action Action, result map[string]any, available []channels.Key) (*change, error) {
	if action == Reopen {
		if s.open() {
			return nil, apperr.Conflict("Dieser Schritt ist noch offen.")
		}
		if s.builtOn {
			return nil, apperr.Conflict("Ein späterer Schritt baut darauf auf und ist schon abgeschlossen.")
		}
		if err := setState(ctx, q, p, s, stepOpen, nil); err != nil {
			return nil, err
		}
		return &change{action: "process.step_reopened", summary: "Schritt wieder geöffnet"}, setDueDates(ctx, q, p, s.RunID)
	}
	if !s.open() {
		return nil, apperr.Conflict("Dieser Schritt ist schon abgeschlossen.")
	}
	switch action {
	case Claim:
		return &change{action: "process.step_claimed", summary: "Schritt übernommen"}, setClaim(ctx, q, s, &p.ID)
	case Release:
		if !s.claimedBy(p) {
			return nil, apperr.Conflict("Du hast diesen Schritt nicht übernommen.")
		}
		return &change{action: "process.step_released", summary: "Schritt zurückgegeben"}, setClaim(ctx, q, s, nil)
	case Skip:
		if s.Condition == nil {
			return nil, apperr.Conflict("Dieser Schritt kann nicht entfallen.")
		}
	case Complete:
		if s.ChecksOwnWork {
			return nil, apperr.Forbidden("Das muss eine andere Person prüfen als die, die den Schritt davor erledigt hat.")
		}
	default:
		return nil, fmt.Errorf("unknown action %q", action)
	}
	if len(s.WaitingFor) > 0 {
		return nil, apperr.Conflict("Vorher müssen andere Schritte abgeschlossen werden.")
	}
	if action == Skip {
		return &change{action: "process.step_skipped", summary: "Schritt entfällt"}, setState(ctx, q, p, s, stepSkipped, nil)
	}
	result, err := CheckValues(s.ResultFields, result, available)
	if err != nil {
		return nil, err
	}
	var stored []byte
	if len(s.ResultFields) > 0 {
		stored = mustJSON(result)
	}
	return &change{action: "process.step_completed", summary: "Schritt erledigt"}, setState(ctx, q, p, s, stepDone, stored)
}

func setClaim(ctx context.Context, q *store.Queries, s RunStep, userID *int64) error {
	if err := q.ClaimProcessStep(ctx, store.ClaimProcessStepParams{TenantID: s.TenantID, ID: s.ID, ClaimedBy: userID}); err != nil {
		return fmt.Errorf("claim step: %w", err)
	}
	return nil
}

func setState(ctx context.Context, q *store.Queries, p access.Principal, s RunStep, state string, result []byte) error {
	arg := store.SetProcessStepStateParams{TenantID: s.TenantID, ID: s.ID, State: state, Result: result}
	if state != stepOpen {
		now := time.Now()
		arg.ClosedBy, arg.ClosedAt = &p.ID, &now
	}
	if err := q.SetProcessStepState(ctx, arg); err != nil {
		return fmt.Errorf("set step state: %w", err)
	}
	return nil
}
