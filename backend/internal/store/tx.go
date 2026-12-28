package store

import (
	"errors"

	"github.com/jackc/pgx/v5"
)

// Tx returns the transaction q runs in, for code that has to write to it without sqlc.
func (q *Queries) Tx() (pgx.Tx, error) {
	tx, ok := q.db.(pgx.Tx)
	if !ok {
		return nil, errors.New("queries do not run in a transaction")
	}
	return tx, nil
}
