package members

import (
	"context"
	"fmt"
	"strings"

	"golang.org/x/text/unicode/norm"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type ImportStatus string

const (
	ImportNew      ImportStatus = "new"
	ImportExisting ImportStatus = "existing"
	ImportInvalid  ImportStatus = "invalid"
)

// ImportRow is a line of the user's file. Problem says what is formally wrong with it, if anything.
type ImportRow struct {
	Line    int
	Input   Input
	Problem string
}

type ImportResult struct {
	Line   int
	Status ImportStatus
	Reason string
}

// Import adds the new valid rows in one transaction and leaves out all others. A dry run saves nothing.
func (s *Service) Import(ctx context.Context, p access.Principal, rows []ImportRow, dryRun bool) ([]ImportResult, error) {
	if err := requireWrite(p); err != nil {
		return nil, err
	}

	var results []ImportResult
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		if !dryRun {
			// Two imports of the same file at once would otherwise both find that nobody exists yet.
			if _, err := q.LockTenant(ctx, p.TenantID); err != nil {
				return fmt.Errorf("lock tenant: %w", err)
			}
		}
		members, err := q.ListClubMembers(ctx, p.TenantID)
		if err != nil {
			return fmt.Errorf("list members: %w", err)
		}
		known := make(map[identity]string, len(members)+len(rows))
		for _, m := range members {
			reason := "Gibt es schon."
			if !m.Active {
				reason = "Gibt es schon als inaktives Mitglied."
			}
			known[identityOf(m.FirstName, m.LastName, value(m.Email))] = reason
		}

		results = make([]ImportResult, 0, len(rows))
		for _, row := range rows {
			result, in, err := check(row, known)
			if err != nil {
				return err
			}
			results = append(results, result)
			if result.Status != ImportNew || dryRun {
				continue
			}
			if _, err := create(ctx, q, p, in, "Mitglied aus einer Datei importiert"); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return results, nil
}

// check adds a new row to known, so that a later row with the same person counts as existing.
func check(row ImportRow, known map[identity]string) (ImportResult, Input, error) {
	if row.Problem != "" {
		return ImportResult{row.Line, ImportInvalid, row.Problem}, Input{}, nil
	}
	in, err := normalize(row.Input)
	if appErr, ok := apperr.As(err); ok {
		return ImportResult{row.Line, ImportInvalid, appErr.Message}, Input{}, nil
	}
	if err != nil {
		return ImportResult{}, Input{}, err
	}
	person := identityOf(in.FirstName, in.LastName, in.Email)
	if reason, exists := known[person]; exists {
		return ImportResult{row.Line, ImportExisting, reason}, Input{}, nil
	}
	known[person] = fmt.Sprintf("Steht schon in Zeile %d der Datei.", row.Line)
	return ImportResult{Line: row.Line, Status: ImportNew}, in, nil
}

type identity struct{ firstName, lastName, email string }

func identityOf(firstName, lastName, email string) identity {
	fold := func(s string) string { return strings.ToLower(norm.NFC.String(strings.Join(strings.Fields(s), " "))) }
	return identity{fold(firstName), fold(lastName), fold(email)}
}
