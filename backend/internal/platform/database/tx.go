package database

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

func InTx(ctx context.Context, pool *pgxpool.Pool, fn func(q *store.Queries) error) error {
	return inTx(ctx, pool, pgx.TxOptions{}, fn)
}

func inTx(ctx context.Context, pool *pgxpool.Pool, options pgx.TxOptions, fn func(q *store.Queries) error) error {
	tx, err := pool.BeginTx(ctx, options)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := fn(store.New(tx)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit tx: %w", err)
	}
	return nil
}

// InTenant runs fn in a transaction that is bound to one tenant. Reads of tenant data need it as well.
func InTenant(ctx context.Context, pool *pgxpool.Pool, tenantID uuid.UUID, fn func(q *store.Queries) error) error {
	return InTx(ctx, pool, bound(ctx, tenantID, fn))
}

// InTenantSnapshot is InTenant for reading with several queries that must all see the same state,
// for example a permission check and the data it protects.
func InTenantSnapshot(ctx context.Context, pool *pgxpool.Pool, tenantID uuid.UUID, fn func(q *store.Queries) error) error {
	return inTx(ctx, pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, bound(ctx, tenantID, fn))
}

func bound(ctx context.Context, tenantID uuid.UUID, fn func(q *store.Queries) error) func(q *store.Queries) error {
	return func(q *store.Queries) error {
		if err := q.SetTenant(ctx, tenantID.String()); err != nil {
			return fmt.Errorf("set tenant: %w", err)
		}
		return fn(q)
	}
}

func IsUniqueViolation(err error) bool { return hasCode(err, "23505") }

func IsForeignKeyViolation(err error) bool { return hasCode(err, "23503") }

func hasCode(err error, code string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == code
}
