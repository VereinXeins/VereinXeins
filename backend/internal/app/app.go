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
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/tasks"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/httpapi"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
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
	// Processes are the ones clubs can run. Without any, operators are not offered the module.
	Processes []processes.Definition
	Mail      mail.Options
}

// Aliases give each embedded handler a distinct field name.
type (
	systemHandler  = system.Handler
	authHandler    = auth.Handler
	usersHandler   = users.Handler
	areasHandler   = areas.Handler
	auditHandler   = audit.Handler
	tenantHandler  = tenants.Handler
	memberHandler  = members.Handler
	moduleHandler  = tenantmodules.Handler
	surveyHandler  = surveys.Handler
	setupHandler   = tenantsetup.Handler
	taskHandler    = tasks.Handler
	runHandler     = processes.Handler
	channelHandler = channels.Handler
	mailHandler    = mail.Handler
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
	*runHandler
	*channelHandler
	*mailHandler
}

func NewHTTPHandler(pool *pgxpool.Pool, logger *slog.Logger, opts Options) (http.Handler, error) {
	authSvc, err := auth.NewService(pool, auth.Options{SessionTTL: opts.SessionTTL, SetupCode: opts.SetupCode})
	if err != nil {
		return nil, err
	}
	processSvc, err := processes.NewService(pool, opts.Processes...)
	if err != nil {
		return nil, err
	}
	mailSvc, err := mail.NewService(pool, logger, opts.Mail)
	if err != nil {
		return nil, err
	}
	modules := []tenantmodules.Manifest{surveys.Manifest, tasks.Manifest}
	if len(opts.Processes) > 0 {
		modules = append(modules, processes.Manifest)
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
			tenantmodules.NewHandler(tenantmodules.NewService(pool, modules...)),
			surveys.NewHandler(surveys.NewService(pool)),
			tenantsetup.NewHandler(tenantsetup.NewService(pool)),
			tasks.NewHandler(tasks.NewService(pool)),
			processes.NewHandler(processSvc),
			channels.NewHandler(channels.NewService(pool)),
			mail.NewHandler(mailSvc),
		},
		Session:        auth.Middleware(authSvc),
		Authenticate:   auth.RequireSession,
		TrustedProxies: opts.TrustedProxies,
	})
}

// RegisterJobs tells the queue who does the work that no request waits for. It has to run before the queue starts.
func RegisterJobs(queue *jobs.Queue, pool *pgxpool.Pool, logger *slog.Logger, opts Options) error {
	mailSvc, err := mail.NewService(pool, logger, opts.Mail)
	if err != nil {
		return err
	}
	return mailSvc.RegisterJobs(queue)
}
