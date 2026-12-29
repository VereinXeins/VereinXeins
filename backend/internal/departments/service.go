// Package departments holds what the people of a tenant are responsible for: the ten that processes name and its own.
package departments

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

// CreateStandard gives a new tenant the departments that processes refer to.
func CreateStandard(ctx context.Context, q *store.Queries, tenantID uuid.UUID) error {
	for _, d := range access.StandardDepartments() {
		_, err := q.CreateDepartment(ctx, store.CreateDepartmentParams{TenantID: tenantID, Key: string(d), Name: access.StandardName(d), Standard: true})
		if err != nil {
			return fmt.Errorf("create department %s: %w", d, err)
		}
	}
	return nil
}
