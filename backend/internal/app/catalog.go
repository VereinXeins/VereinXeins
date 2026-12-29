package app

import (
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/tasks"
)

// Catalog lists every permission a department can have. A permission that is not announced here does not exist.
func Catalog() (access.Catalog, error) {
	return access.NewCatalog(
		members.Permissions, areas.Permissions, channels.Permissions, mail.Permissions, audit.Permissions,
		tasks.Permissions, surveys.Permissions,
	)
}
