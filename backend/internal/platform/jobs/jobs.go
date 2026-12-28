// Package jobs runs work in the background. It is the only package that knows River.
package jobs

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"reflect"
	"runtime/debug"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivertype"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const (
	schema = "jobs"
	// River waits attempt⁴ seconds before it tries again, so the last attempt is about a day after the first.
	maxAttempts = 14
	// The server is small and shares its database connections with the API.
	maxWorkers = 2
	timeout    = time.Minute
	// After a crash nobody else works on a job, so it does not have to wait for long.
	rescueAfter = 5 * time.Minute
	// SoftStop is how long running jobs may take to finish when the app stops, before they are interrupted.
	SoftStop = 8 * time.Second
)

// What went wrong is only in the server log, because jobs belong to no club and are visible without its rights.
var errLogged = errors.New("failed, see the server log")

// Args describe one job. They are stored without row-level security and may only hold ids, see Handle.
type Args interface{ Kind() string }

// Queue stores jobs and works on them. Handlers have to be added before Start.
type Queue struct {
	client   *river.Client[pgx.Tx]
	workers  *river.Workers
	logger   *slog.Logger
	handlers int
	started  bool
}

func New(pool *pgxpool.Pool, logger *slog.Logger) (*Queue, error) {
	return newQueue(pool, logger, SoftStop)
}

func newQueue(pool *pgxpool.Pool, logger *slog.Logger, softStop time.Duration) (*Queue, error) {
	workers := river.NewWorkers()
	client, err := river.NewClient(riverpgxv5.New(pool), &river.Config{
		Schema:               schema,
		Logger:               logger,
		Workers:              workers,
		Queues:               map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: maxWorkers}},
		MaxAttempts:          maxAttempts,
		JobTimeout:           timeout,
		RescueStuckJobsAfter: rescueAfter,
		SoftStopTimeout:      softStop,
		// Looking every second is fast enough and spares the connection that LISTEN would keep.
		PollOnly: true,
		// The app does not own the tables, so it may not rebuild their indexes.
		ReindexerIndexNames: []string{},
	})
	if err != nil {
		return nil, fmt.Errorf("create job queue: %w", err)
	}
	return &Queue{client: client, workers: workers, logger: logger}, nil
}

// Handle registers who works on jobs of type T. A job can run twice in rare cases, so work has to check first
// whether there is still something to do. It is repeated if work fails, unless the error is Permanent.
func Handle[T Args](q *Queue, work func(context.Context, T) error) error {
	var args T
	if err := onlyIDs(reflect.TypeOf(args)); err != nil {
		return fmt.Errorf("job %q: %w", args.Kind(), err)
	}
	err := river.AddWorkerSafely(q.workers, river.WorkFunc(func(ctx context.Context, job *river.Job[T]) error {
		return q.run(ctx, job.JobRow, func() error { return work(ctx, job.Args) })
	}))
	if err != nil {
		return fmt.Errorf("add handler: %w", err)
	}
	q.handlers++
	return nil
}

func onlyIDs(t reflect.Type) error {
	if t.Kind() != reflect.Struct {
		return errors.New("args must be a struct")
	}
	for i := range t.NumField() {
		f := t.Field(i)
		if f.Type != reflect.TypeFor[uuid.UUID]() && f.Type != reflect.TypeFor[int64]() {
			return fmt.Errorf("field %s is no id", f.Name)
		}
	}
	return nil
}

func (q *Queue) run(ctx context.Context, job *rivertype.JobRow, work func() error) error {
	err := recovered(work)
	switch {
	case err == nil:
		return nil
	case errors.Is(ctx.Err(), context.Canceled):
		// The app is stopping. This is not the fault of the job and does not count as an attempt.
		return river.JobSnooze(0)
	}
	attrs := []any{"error", err, "kind", job.Kind, "job_id", job.ID, "attempt", job.Attempt}
	if _, permanent := errors.AsType[permanentError](err); permanent {
		q.logger.ErrorContext(ctx, "job failed for good", attrs...)
		return river.JobCancel(errLogged)
	}
	if job.Attempt >= job.MaxAttempts {
		q.logger.ErrorContext(ctx, "job failed for the last time", attrs...)
	} else {
		q.logger.WarnContext(ctx, "job failed, trying again later", attrs...)
	}
	return errLogged
}

func recovered(work func() error) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v\n%s", r, debug.Stack())
		}
	}()
	return work()
}

type permanentError struct{ error }

func (e permanentError) Unwrap() error { return e.error }

// Permanent marks an error that trying again cannot fix.
func Permanent(err error) error { return permanentError{err} }

// Enqueue adds a job in the transaction of q, so it exists exactly if the change that caused it does.
func (q *Queue) Enqueue(ctx context.Context, tx *store.Queries, args Args) error {
	t, err := tx.Tx()
	if err != nil {
		return err
	}
	if _, err := q.client.InsertTx(ctx, t, args, nil); err != nil {
		return fmt.Errorf("enqueue job %q: %w", args.Kind(), err)
	}
	return nil
}

// Every adds a job at each start and then after every interval, unless the previous one is still open.
// The job has to find out from the data what is due, so that nothing is missed while the app was down.
func (q *Queue) Every(interval time.Duration, args Args) {
	opts := &river.InsertOpts{UniqueOpts: river.UniqueOpts{ByState: []rivertype.JobState{
		rivertype.JobStateAvailable, rivertype.JobStatePending, rivertype.JobStateRunning, rivertype.JobStateRetryable, rivertype.JobStateScheduled,
	}}}
	q.client.PeriodicJobs().Add(river.NewPeriodicJob(river.PeriodicInterval(interval),
		func() (river.JobArgs, *river.InsertOpts) { return args, opts },
		&river.PeriodicJobOpts{RunOnStart: true}))
}

// Start works on jobs until Stop. Without any handler there is nothing to do.
func (q *Queue) Start(ctx context.Context) error {
	if q.handlers == 0 {
		return nil
	}
	if err := q.client.Start(context.WithoutCancel(ctx)); err != nil {
		return fmt.Errorf("start job queue: %w", err)
	}
	q.started = true
	return nil
}

// Stop lets running jobs finish for SoftStop and then interrupts them. The next start continues with those.
func (q *Queue) Stop(ctx context.Context) error {
	if !q.started {
		return nil
	}
	if err := q.client.Stop(ctx); err != nil {
		return fmt.Errorf("stop job queue: %w", err)
	}
	return nil
}
