package app

import (
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/appfunctions/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/appfunctions/tasks"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/areas"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/auth"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/httpapi"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/privatespace"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/system"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenants"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantsetup"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

type Options struct {
	SessionTTL     time.Duration
	SessionIdleTTL time.Duration
	SetupCode      string
	SecureCookie   bool
	TrustedProxies []*net.IPNet
	// Processes are the ones clubs can run. Without any, operators are not offered the app function.
	Processes []processes.Definition
	Mail      mail.Options
	// PublicURL is the address of the app in the browser.
	PublicURL string
}

// Aliases give each embedded handler a distinct field name.
type (
	systemHandler      = system.Handler
	authHandler        = auth.Handler
	usersHandler       = users.Handler
	areasHandler       = areas.Handler
	auditHandler       = audit.Handler
	tenantHandler      = tenants.Handler
	memberHandler      = members.Handler
	appFunctionHandler = tenantfunctions.Handler
	surveyHandler      = surveys.Handler
	setupHandler       = tenantsetup.Handler
	taskHandler        = tasks.Handler
	runHandler         = processes.Handler
	channelHandler     = channels.Handler
	deptHandler        = departments.Handler
	mailHandler        = mail.Handler
	privateHandler     = privatespace.Handler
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
	*appFunctionHandler
	*surveyHandler
	*setupHandler
	*taskHandler
	*runHandler
	*channelHandler
	*deptHandler
	*mailHandler
	*privateHandler
}

// NewHTTPHandler also tells the queue who does which work, so it has to run before the queue starts.
func NewHTTPHandler(pool *pgxpool.Pool, logger *slog.Logger, queue *jobs.Queue, opts Options) (http.Handler, error) {
	catalog, err := Catalog()
	if err != nil {
		return nil, err
	}
	access.ShowNames(catalog)
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: opts.SessionTTL, SessionIdleTTL: opts.SessionIdleTTL, SetupCode: opts.SetupCode, Logger: logger, Catalog: catalog})
	if err != nil {
		return nil, err
	}
	processSvc, err := processes.NewService(pool, opts.Processes...)
	if err != nil {
		return nil, err
	}
	mailSvc, err := mail.NewService(pool, logger, queue, opts.Mail)
	if err != nil {
		return nil, err
	}
	surveySvc := surveys.NewService(pool, mailSvc, opts.PublicURL)
	if err := surveySvc.Schedule(queue); err != nil {
		return nil, err
	}
	appFunctions := []tenantfunctions.Manifest{surveys.Manifest, tasks.Manifest}
	if len(opts.Processes) > 0 {
		appFunctions = append(appFunctions, processes.Manifest)
	}

	return httpapi.New(httpapi.Options{
		Logger: logger,
		Server: server{
			system.NewHandler(pool),
			auth.NewHandler(authSvc, opts.SecureCookie),
			users.NewHandler(users.NewService(pool)),
			areas.NewHandler(areas.NewService(pool)),
			audit.NewHandler(audit.NewService(pool)),
			tenants.NewHandler(tenants.NewService(pool, catalog)),
			members.NewHandler(members.NewService(pool)),
			tenantfunctions.NewHandler(tenantfunctions.NewService(pool, appFunctions...)),
			surveys.NewHandler(surveySvc),
			tenantsetup.NewHandler(tenantsetup.NewService(pool)),
			tasks.NewHandler(tasks.NewService(pool)),
			processes.NewHandler(processSvc),
			channels.NewHandler(channels.NewService(pool)),
			departments.NewHandler(departments.NewService(pool, catalog)),
			mail.NewHandler(mailSvc),
			privatespace.NewHandler(privatespace.NewService(pool, catalog, tasks.Manifest.Key)),
		},
		Session:        auth.Middleware(authSvc),
		Authenticate:   auth.RequireSession,
		TrustedProxies: opts.TrustedProxies,
	})
}
