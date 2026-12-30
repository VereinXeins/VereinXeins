package processes

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var Manifest = tenantfunctions.Manifest{
	Key:         "processes",
	Name:        "Prozesse",
	Description: "Wiederkehrende Prozesse mit Schritten für die zuständigen Ressorts.",
}

type State string

const (
	Running   State = "running"
	Completed State = "completed"
	Cancelled State = "cancelled"
)

type Service struct {
	pool        *pgxpool.Pool
	definitions []Definition
}

func NewService(pool *pgxpool.Pool, definitions ...Definition) (*Service, error) {
	keys := map[string]bool{}
	for _, d := range definitions {
		if err := d.Validate(); err != nil {
			return nil, fmt.Errorf("process %q: %w", d.Key, err)
		}
		if keys[d.Key] {
			return nil, fmt.Errorf("process %q is described twice", d.Key)
		}
		keys[d.Key] = true
	}
	return &Service{pool: pool, definitions: definitions}, nil
}

// Run is a run as the caller sees it.
type Run struct {
	store.ProcessesRun
	Steps []RunStep
	// InputFields and Inputs are what was asked at the start and what was answered.
	InputFields []Field
	Inputs      map[string]any
	// Foreseen are the channels of the process, Available those of them the club uses.
	Foreseen, Available []channels.Key
	// CanManage is true for the responsible person while the run is running.
	CanManage bool
	// CanTakeOver is true for others in the owning department, in case the responsible person drops out.
	CanTakeOver bool
	// Names has everyone who is mentioned in the run.
	Names map[int64]string
}

type Startable struct {
	Definition
	// Unstaffed departments have a step but no active person.
	Unstaffed []access.Department
}

func (d Definition) mayStart(p access.Principal) bool {
	return slices.ContainsFunc(d.StartedBy, p.HasDepartment)
}

func (s *Service) Startable(ctx context.Context, p access.Principal) ([]Startable, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return nil, err
	}
	var out []Startable
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		people, err := users.Directory(ctx, q, p)
		if err != nil {
			return err
		}
		for _, d := range s.definitions {
			if d.mayStart(p) {
				out = append(out, Startable{Definition: d, Unstaffed: unstaffed(d, people)})
			}
		}
		return nil
	})
	return out, err
}

func unstaffed(d Definition, people []users.Colleague) []access.Department {
	var out []access.Department
	for _, step := range d.Steps {
		if step.Department != "" && !slices.ContainsFunc(people, func(c users.Colleague) bool { return c.HasDepartment(step.Department) }) {
			out = append(out, step.Department)
		}
	}
	return access.SortDepartments(out)
}

type StartInput struct {
	Process, Title string
	EventDate      time.Time
	Inputs         map[string]any
}

func (s *Service) Start(ctx context.Context, p access.Principal, in StartInput) (Run, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return Run{}, err
	}
	i := slices.IndexFunc(s.definitions, func(d Definition) bool { return d.Key == in.Process })
	if i < 0 {
		return Run{}, apperr.NotFound("Prozess nicht gefunden.")
	}
	d := s.definitions[i]
	if !d.mayStart(p) {
		return Run{}, apperr.Forbidden("Diesen Prozess kann nur ein dafür vorgesehenes Ressort starten.")
	}
	title, err := validTitle(in.Title)
	if err != nil {
		return Run{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Run{}, fmt.Errorf("generate id: %w", err)
	}

	var out Run
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		available, err := channels.UsedOf(ctx, q, p.TenantID, d.Channels)
		if err != nil {
			return err
		}
		inputs, err := CheckValues(d.Inputs, in.Inputs, available)
		if err != nil {
			return err
		}
		foreseen := make([]string, 0, len(d.Channels))
		for _, c := range d.Channels {
			foreseen = append(foreseen, string(c))
		}
		if err := q.CreateProcessRun(ctx, store.CreateProcessRunParams{
			ID: id, TenantID: p.TenantID, ProcessKey: d.Key, ProcessVersion: d.Version, ProcessName: d.Name,
			OwnerDepartment: string(d.Owner), Title: title, EventDate: in.EventDate, ResponsibleID: p.ID,
			InputFields: mustJSON(append([]Field{}, d.Inputs...)), Inputs: mustJSON(inputs), Channels: foreseen,
		}); err != nil {
			return fmt.Errorf("create run: %w", err)
		}
		for i, step := range d.Steps {
			if err := addStep(ctx, q, p, id, i+1, step); err != nil {
				return err
			}
		}
		if err := setDueDates(ctx, q, p, id); err != nil {
			return err
		}
		if err := record(ctx, q, p, id, "process.started", "Durchgang gestartet", map[string]any{"process": d.Key, "version": d.Version}); err != nil {
			return err
		}
		out, err = load(ctx, q, p, id)
		return err
	})
	return out, err
}

func addStep(ctx context.Context, q *store.Queries, p access.Principal, runID uuid.UUID, position int, s Step) error {
	id, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("generate id: %w", err)
	}
	var dueDays *int32
	if s.DueDays != nil {
		days := int32(*s.DueDays)
		dueDays = &days
	}
	if err := q.AddProcessStep(ctx, store.AddProcessStepParams{
		ID: id, TenantID: p.TenantID, RunID: runID, Position: int32(position), Key: s.Key, Title: s.Title, Instruction: s.Instruction,
		Condition: optional(s.Condition), Department: optional(string(s.Department)), Light: string(s.Light), DueDays: dueDays,
		AfterSteps: append([]string{}, s.After...), ChecksStep: optional(s.Checks),
		Module: optional(string(s.Module)), ResultFields: mustJSON(append([]Field{}, s.Result...)),
	}); err != nil {
		return fmt.Errorf("add step %q: %w", s.Key, err)
	}
	return nil
}

func setDueDates(ctx context.Context, q *store.Queries, p access.Principal, runID uuid.UUID) error {
	if err := q.SetProcessDueDates(ctx, store.SetProcessDueDatesParams{TenantID: p.TenantID, RunID: runID}); err != nil {
		return fmt.Errorf("set due dates: %w", err)
	}
	return nil
}

func (s *Service) List(ctx context.Context, p access.Principal, includeClosed bool) ([]Run, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return nil, err
	}
	var out []Run
	err := database.InTenantSnapshot(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		out, err = visible(ctx, q, p, nil, includeClosed)
		return err
	})
	return out, err
}

func (s *Service) Get(ctx context.Context, p access.Principal, id uuid.UUID) (Run, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return Run{}, err
	}
	var out Run
	err := database.InTenantSnapshot(ctx, s.pool, p.TenantID, func(q *store.Queries) (err error) {
		out, err = load(ctx, q, p, id)
		return err
	})
	return out, err
}

// Update moves the due dates of open steps along with the event date. Without inputs, they stay as they are.
func (s *Service) Update(ctx context.Context, p access.Principal, id uuid.UUID, version int64, title string, eventDate time.Time, inputs map[string]any) (Run, error) {
	return s.manage(ctx, p, id, func(q *store.Queries, run Run) (*change, error) {
		title, err := validTitle(title)
		if err != nil {
			return nil, err
		}
		var changed []string
		if title != run.Title {
			changed = append(changed, "title")
		}
		if !eventDate.Equal(run.EventDate) {
			changed = append(changed, "eventDate")
		}
		if inputs == nil {
			inputs = run.Inputs
		} else if inputs, err = CheckValues(run.InputFields, inputs, withChosen(run.Available, run.InputFields, run.Inputs)); err != nil {
			return nil, err
		}
		if !reflect.DeepEqual(inputs, run.Inputs) {
			changed = append(changed, "inputs")
		}
		if len(changed) == 0 {
			return nil, nil
		}
		if err := checkEditable(run, version); err != nil {
			return nil, err
		}
		if err := q.UpdateProcessRun(ctx, store.UpdateProcessRunParams{TenantID: p.TenantID, ID: id, Title: title, EventDate: eventDate, Inputs: mustJSON(inputs)}); err != nil {
			return nil, fmt.Errorf("update run: %w", err)
		}
		if err := setDueDates(ctx, q, p, id); err != nil {
			return nil, err
		}
		return &change{"process.updated", "Durchgang geändert", map[string]any{"changedFields": changed}}, nil
	})
}

// TakeOver makes the caller responsible. The steps of the responsible person move along without a claim.
func (s *Service) TakeOver(ctx context.Context, p access.Principal, id uuid.UUID, version int64) (Run, error) {
	return s.locked(ctx, p, id, func(q *store.Queries, run Run) (*change, error) {
		if run.ResponsibleID == p.ID && run.State == string(Running) {
			return nil, nil
		}
		if !p.HasDepartment(access.Department(run.OwnerDepartment)) {
			return nil, apperr.Forbidden("Das kann nur jemand aus dem verantwortlichen Ressort.")
		}
		if err := checkEditable(run, version); err != nil {
			return nil, err
		}
		if err := q.SetProcessRunResponsible(ctx, store.SetProcessRunResponsibleParams{TenantID: p.TenantID, ID: id, ResponsibleID: p.ID}); err != nil {
			return nil, fmt.Errorf("set responsible: %w", err)
		}
		if err := q.ReleaseStepsOfResponsible(ctx, store.ReleaseStepsOfResponsibleParams{TenantID: p.TenantID, RunID: id}); err != nil {
			return nil, fmt.Errorf("release steps: %w", err)
		}
		return &change{"process.taken_over", "Verantwortung für Durchgang übernommen", nil}, nil
	})
}

// Close is final. Completing needs all steps closed, cancelling skips the open ones.
func (s *Service) Close(ctx context.Context, p access.Principal, id uuid.UUID, version int64, state State) (Run, error) {
	return s.manage(ctx, p, id, func(q *store.Queries, run Run) (*change, error) {
		if err := checkEditable(run, version); err != nil {
			return nil, err
		}
		done := change{"process.completed", "Durchgang abgeschlossen", nil}
		if state == Cancelled {
			done = change{"process.cancelled", "Durchgang abgebrochen", nil}
			if err := q.SkipOpenProcessSteps(ctx, store.SkipOpenProcessStepsParams{TenantID: p.TenantID, RunID: id, ClosedBy: p.ID}); err != nil {
				return nil, fmt.Errorf("skip open steps: %w", err)
			}
		} else if slices.ContainsFunc(run.Steps, RunStep.open) {
			return nil, apperr.Conflict("Es sind noch Schritte offen.")
		}
		if err := q.CloseProcessRun(ctx, store.CloseProcessRunParams{TenantID: p.TenantID, ID: id, State: string(state)}); err != nil {
			return nil, fmt.Errorf("close run: %w", err)
		}
		return &done, nil
	})
}

// change is what the log says about it. Titles and names stay out, because entries can never be deleted.
type change struct {
	action, summary string
	details         map[string]any
}

func (s *Service) manage(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, run Run) (*change, error)) (Run, error) {
	return s.locked(ctx, p, id, func(q *store.Queries, run Run) (*change, error) {
		if run.ResponsibleID != p.ID {
			return nil, apperr.Forbidden("Das kann nur die verantwortliche Person.")
		}
		return apply(q, run)
	})
}

func checkEditable(run Run, version int64) error {
	if err := apperr.CheckVersion(run.Version, version); err != nil {
		return err
	}
	if run.State != string(Running) {
		return apperr.Conflict("Der Durchgang ist beendet.")
	}
	return nil
}

// locked lets changes to a run happen one after the other, each with one new version and one log entry.
// Without a change, neither is written.
func (s *Service) locked(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, run Run) (*change, error)) (Run, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return Run{}, err
	}
	var out Run
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if err := q.LockProcessRun(ctx, store.LockProcessRunParams{TenantID: p.TenantID, ID: id}); err != nil {
			return fmt.Errorf("lock run: %w", err)
		}
		before, err := load(ctx, q, p, id)
		if err != nil {
			return err
		}
		done, err := apply(q, before)
		if err != nil {
			return err
		}
		if done == nil {
			out = before
			return nil
		}
		if err := q.TouchProcessRun(ctx, store.TouchProcessRunParams{TenantID: p.TenantID, ID: id}); err != nil {
			return fmt.Errorf("raise version: %w", err)
		}
		if err := record(ctx, q, p, id, done.action, done.summary, done.details); err != nil {
			return err
		}
		out, err = load(ctx, q, p, id)
		return err
	})
	return out, err
}

func load(ctx context.Context, q *store.Queries, p access.Principal, id uuid.UUID) (Run, error) {
	runs, err := visible(ctx, q, p, &id, true)
	if err != nil {
		return Run{}, err
	}
	if len(runs) == 0 {
		return Run{}, apperr.NotFound("Durchgang nicht gefunden.")
	}
	return runs[0], nil
}

func visible(ctx context.Context, q *store.Queries, p access.Principal, id *uuid.UUID, includeClosed bool) ([]Run, error) {
	departments := make([]string, 0, len(p.Departments))
	for _, d := range p.Departments {
		departments = append(departments, string(d))
	}
	rows, err := q.ListProcessRuns(ctx, store.ListProcessRunsParams{
		TenantID: p.TenantID, RunID: id, IncludeClosed: includeClosed, UserID: p.ID, DepartmentKeys: departments,
	})
	if err != nil {
		return nil, fmt.Errorf("list runs: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	steps, err := q.ListProcessSteps(ctx, store.ListProcessStepsParams{TenantID: p.TenantID, RunIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list steps: %w", err)
	}
	people, err := users.Directory(ctx, q, p)
	if err != nil {
		return nil, err
	}
	names := map[int64]string{}
	for _, c := range people {
		names[c.ID] = c.DisplayName
	}
	byRun := map[uuid.UUID][]store.ProcessesStep{}
	for _, step := range steps {
		byRun[step.RunID] = append(byRun[step.RunID], step)
	}
	var foreseen []channels.Key
	for _, r := range rows {
		foreseen = append(foreseen, channelsOf(r)...)
	}
	used, err := channels.UsedOf(ctx, q, p.TenantID, foreseen)
	if err != nil {
		return nil, err
	}
	out := make([]Run, 0, len(rows))
	for _, r := range rows {
		run := Run{
			ProcessesRun: r, Names: names, Foreseen: channelsOf(r), Available: []channels.Key{},
			CanManage:   r.ResponsibleID == p.ID && r.State == string(Running),
			CanTakeOver: r.ResponsibleID != p.ID && r.State == string(Running) && p.HasDepartment(access.Department(r.OwnerDepartment)),
		}
		for _, c := range used {
			if slices.Contains(run.Foreseen, c) {
				run.Available = append(run.Available, c)
			}
		}
		if err := json.Unmarshal(r.InputFields, &run.InputFields); err != nil {
			return nil, fmt.Errorf("read input fields of run %s: %w", r.ID, err)
		}
		if err := json.Unmarshal(r.Inputs, &run.Inputs); err != nil {
			return nil, fmt.Errorf("read inputs of run %s: %w", r.ID, err)
		}
		if run.Steps, err = stepsFor(p, r, byRun[r.ID]); err != nil {
			return nil, err
		}
		out = append(out, run)
	}
	return out, nil
}

func channelsOf(r store.ProcessesRun) []channels.Key {
	out := make([]channels.Key, 0, len(r.Channels))
	for _, c := range r.Channels {
		out = append(out, channels.Key(c))
	}
	return out
}

// mustJSON is only for values that always have a JSON form: fields from code and checked values.
func mustJSON(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(fmt.Sprintf("processes: %v", err))
	}
	return b
}

func validTitle(title string) (string, error) {
	if title = strings.TrimSpace(title); title == "" {
		return "", apperr.Invalid("Bitte einen Titel angeben.")
	}
	return title, nil
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func record(ctx context.Context, q *store.Queries, p access.Principal, runID uuid.UUID, action, summary string, details map[string]any) error {
	return audit.Record(ctx, q, p, audit.Entry{Action: action, EntityType: "process_run", EntityID: runID.String(), Summary: summary, Details: details})
}
