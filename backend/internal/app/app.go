package app

import (
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/tasks"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/httpapi"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/system"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantmodules"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenants"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantsetup"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

type Options struct {
	SessionTTL     time.Duration
	SetupCode      string
	SecureCookie   bool
	TrustedProxies []*net.IPNet
}

// Aliases give each embedded handler a distinct field name.
type (
	systemHandler = system.Handler
	authHandler   = auth.Handler
	usersHandler  = users.Handler
	areasHandler  = areas.Handler
	auditHandler  = audit.Handler
	tenantHandler = tenants.Handler
	memberHandler = members.Handler
	moduleHandler = tenantmodules.Handler
	surveyHandler = surveys.Handler
	setupHandler  = tenantsetup.Handler
	taskHandler   = tasks.Handler
)

// server combines the feature handlers into the generated api.StrictServerInterface.
type server struct {
	*systemHandler
	*authHandler
	*usersHandler
	*areasHandler
	*auditHandler
	*tenantHandler
	*memberHandler
	*moduleHandler
	*surveyHandler
	*setupHandler
	*taskHandler
}

func NewHTTPHandler(pool *pgxpool.Pool, logger *slog.Logger, opts Options) (http.Handler, error) {
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: opts.SessionTTL, SetupCode: opts.SetupCode})
	if err != nil {
		return nil, err
	}

	return httpapi.New(httpapi.Options{
		Logger: logger,
		Server: server{
			system.NewHandler(pool),
			auth.NewHandler(authSvc, opts.SecureCookie),
			users.NewHandler(users.NewService(pool)),
			areas.NewHandler(areas.NewService(pool)),
			audit.NewHandler(audit.NewService(pool)),
			tenants.NewHandler(tenants.NewService(pool)),
			members.NewHandler(members.NewService(pool)),
			tenantmodules.NewHandler(tenantmodules.NewService(pool, surveys.Manifest, tasks.Manifest)),
			surveys.NewHandler(surveys.NewService(pool)),
			tenantsetup.NewHandler(tenantsetup.NewService(pool)),
			tasks.NewHandler(tasks.NewService(pool)),
		},
		Session:        auth.Middleware(authSvc),
		Authenticate:   auth.RequireSession,
		TrustedProxies: opts.TrustedProxies,
	})
}
