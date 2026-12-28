package jobs

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/testsupport"
)

type greet struct {
	Person uuid.UUID `json:"person"`
}

func (greet) Kind() string { return "greet" }

type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.b.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.b.String()
}

func start(t *testing.T, pool *pgxpool.Pool, softStop time.Duration, work func(context.Context, greet) error) (*Queue, *syncBuffer) {
	t.Helper()
	log := &syncBuffer{}
	q, err := newQueue(pool, slog.New(slog.NewTextHandler(log, nil)), softStop)
	if err != nil {
		t.Fatal(err)
	}
	if err := Handle(q, work); err != nil {
		t.Fatal(err)
	}
	if err := q.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { stop(t, q) })
	return q, log
}

func stop(t *testing.T, q *Queue) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := q.Stop(ctx); err != nil {
		t.Error(err)
	}
}

func enqueue(t *testing.T, pool *pgxpool.Pool, q *Queue, args Args) {
	t.Helper()
	err := database.InTx(context.Background(), pool, func(tx *store.Queries) error { return q.Enqueue(context.Background(), tx, args) })
	if err != nil {
		t.Fatal(err)
	}
}

func receive[T any](t *testing.T, ch <-chan T) (v T) {
	t.Helper()
	select {
	case v = <-ch:
	case <-time.After(15 * time.Second):
		t.Fatal("the job did not run")
	}
	return v
}

type row struct {
	State   string
	Attempt int
	Errors  string
}

func waitFor(t *testing.T, pool *pgxpool.Pool, done func(row) bool) (r row) {
	t.Helper()
	for range 150 {
		err := pool.QueryRow(context.Background(), "SELECT state::text, attempt, coalesce(errors::text, '') FROM jobs.river_job").Scan(&r.State, &r.Attempt, &r.Errors)
		if err != nil {
			t.Fatal(err)
		}
		if done(r) {
			return r
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("job stays %+v", r)
	return r
}

func TestJobExistsOnlyIfItsTransactionCommits(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	ran := make(chan greet, 2)
	q, _ := start(t, pool, time.Second, func(_ context.Context, g greet) error { ran <- g; return nil })

	refused := errors.New("refused")
	err := database.InTx(context.Background(), pool, func(tx *store.Queries) error {
		if err := q.Enqueue(context.Background(), tx, greet{uuid.New()}); err != nil {
			return err
		}
		return refused
	})
	if !errors.Is(err, refused) {
		t.Fatal(err)
	}
	want := greet{uuid.New()}
	enqueue(t, pool, q, want)
	if got := receive(t, ran); got != want {
		t.Errorf("got %v, want %v", got, want)
	}
	waitFor(t, pool, func(r row) bool { return r.State == "completed" })
	if len(ran) != 0 {
		t.Error("the job of the failed transaction ran as well")
	}
}

func TestFailedJobIsRepeatedAndKeepsDetailsOutOfTheTable(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	var tries int
	q, log := start(t, pool, time.Second, func(context.Context, greet) error {
		tries++
		switch tries {
		case 1:
			return errors.New("mia@example.org refused")
		case 2:
			panic("mia@example.org again")
		}
		return nil
	})
	enqueue(t, pool, q, greet{uuid.New()})
	waitFor(t, pool, func(r row) bool { return r.Attempt == 2 && r.State == "retryable" })
	if _, err := pool.Exec(context.Background(), "UPDATE jobs.river_job SET scheduled_at = now()"); err != nil {
		t.Fatal(err)
	}
	r := waitFor(t, pool, func(r row) bool { return r.State == "completed" })
	if r.Attempt != 3 || r.Errors == "" || strings.Contains(r.Errors, "mia") {
		t.Errorf("unexpected job: %+v", r)
	}
	if out := log.String(); strings.Count(out, "mia@example.org") < 2 {
		t.Errorf("the log must say what went wrong: %s", out)
	}
}

func TestPermanentErrorIsNotRepeated(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	q, _ := start(t, pool, time.Second, func(context.Context, greet) error { return Permanent(errors.New("no such person")) })
	enqueue(t, pool, q, greet{uuid.New()})
	if r := waitFor(t, pool, func(r row) bool { return r.State == "cancelled" }); r.Attempt != 1 {
		t.Errorf("unexpected job: %+v", r)
	}
}

func TestInterruptedJobContinuesAfterTheNextStart(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	running := make(chan bool, 1)
	q, _ := start(t, pool, 100*time.Millisecond, func(ctx context.Context, _ greet) error {
		running <- true
		<-ctx.Done()
		return ctx.Err()
	})
	enqueue(t, pool, q, greet{uuid.New()})
	receive(t, running)
	stop(t, q)
	if r := waitFor(t, pool, func(r row) bool { return r.State != "running" }); r.State != "available" || r.Attempt != 0 {
		t.Errorf("an interrupted job must not lose an attempt: %+v", r)
	}

	again := make(chan bool, 1)
	start(t, pool, time.Second, func(context.Context, greet) error { again <- true; return nil })
	receive(t, again)
}

func TestRegularJobRunsAtStartAndNeverPilesUp(t *testing.T) {
	pool, _ := testsupport.NewDatabase(t)
	q, err := New(pool, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	running, finish := make(chan bool, 1), make(chan bool)
	if err := Handle(q, func(context.Context, greet) error { running <- true; <-finish; return nil }); err != nil {
		t.Fatal(err)
	}
	q.Every(time.Second, greet{})
	if err := q.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	receive(t, running)
	time.Sleep(2500 * time.Millisecond)
	var n int
	if err := pool.QueryRow(context.Background(), "SELECT count(*) FROM jobs.river_job").Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Errorf("%d jobs although the first is still running", n)
	}
	close(finish)
	receive(t, running)
	stop(t, q)
}

type withName struct{ Name string }

func (withName) Kind() string { return "with_name" }

func TestArgsMayOnlyHoldIDs(t *testing.T) {
	q := &Queue{}
	if err := Handle(q, func(context.Context, withName) error { return nil }); err == nil {
		t.Error("a job with a name in its args was accepted")
	}
}

func TestQueueWithoutHandlersStaysIdle(t *testing.T) {
	q := &Queue{}
	if err := errors.Join(q.Start(context.Background()), q.Stop(context.Background())); err != nil {
		t.Error(err)
	}
}

// An update of River may need new tables or columns, which only our own migrations may add.
func TestSchemaMatchesRiver(t *testing.T) {
	_, owner := testsupport.NewDatabase(t)
	ctx := context.Background()
	if _, err := owner.Exec(ctx, "CREATE SCHEMA river"); err != nil {
		t.Fatal(err)
	}
	m, err := rivermigrate.New(riverpgxv5.New(owner), &rivermigrate.Config{Schema: "river", Logger: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		t.Fatal(err)
	}

	describe := func(schema string) []string {
		rows, err := owner.Query(ctx, `
			SELECT replace(d, $1::text || '.', '') FROM (
				SELECT concat_ws(' ', 'column', c.relname, c.relpersistence, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(def.adbin, def.adrelid)) AS d
				FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
				LEFT JOIN pg_attrdef def ON def.adrelid = c.oid AND def.adnum = a.attnum
				WHERE c.relnamespace = $1::text::regnamespace AND c.relkind = 'r' AND c.relname <> 'river_migration'
				UNION ALL
				SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = $1::text AND tablename <> 'river_migration'
				UNION ALL
				SELECT concat_ws(' ', 'constraint', conrelid::regclass::text, conname, pg_get_constraintdef(oid)) FROM pg_constraint
				WHERE connamespace = $1::text::regnamespace AND conrelid::regclass::text NOT LIKE '%river_migration'
				UNION ALL
				SELECT concat_ws(' ', 'trigger', tgname, pg_get_triggerdef(oid)) FROM pg_trigger
				WHERE tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace = $1::text::regnamespace)
				UNION ALL
				SELECT concat_ws(' ', 'function', proname, prosrc) FROM pg_proc WHERE pronamespace = $1::text::regnamespace
				UNION ALL
				SELECT concat_ws(' ', 'state', enumlabel, row_number() OVER (ORDER BY enumsortorder)) FROM pg_enum
				WHERE enumtypid = ($1::text || '.river_job_state')::regtype
			) x ORDER BY 1`, schema)
		if err != nil {
			t.Fatal(err)
		}
		list, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}
		return list
	}
	ours, theirs := describe("jobs"), describe("river")
	for _, d := range theirs {
		if !slices.Contains(ours, d) {
			t.Errorf("missing or different in our migrations: %s", d)
		}
	}
	for _, d := range ours {
		if !slices.Contains(theirs, d) {
			t.Errorf("only in our migrations: %s", d)
		}
	}
}
