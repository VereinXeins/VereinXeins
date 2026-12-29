package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/departments"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/devseed"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/config"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes/sample"
)

func main() {
	command := "serve"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	if err := run(command); err != nil {
		slog.Error(command+" failed", "error", err)
		os.Exit(1)
	}
}

func run(command string) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	logger := newLogger(cfg)
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	switch command {
	case "serve":
		return serve(ctx, cfg, logger)
	case "migrate":
		return database.Migrate(cfg.DatabaseURL)
	case "seed":
		return seed(ctx, cfg)
	default:
		return fmt.Errorf("unknown command %q, want serve, migrate or seed", command)
	}
}

// seed creates the demo accounts on a test server; a database with accounts is left untouched.
func seed(ctx context.Context, cfg config.Config) error {
	password := os.Getenv("SEED_PASSWORD")
	if password == "" {
		return errors.New("SEED_PASSWORD is required")
	}
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	err = devseed.Run(ctx, pool, devseed.WithPassword(password))
	if errors.Is(err, devseed.ErrNotEmpty) {
		slog.Info("database already has accounts, nothing seeded")
		return nil
	}
	return err
}

func serve(ctx context.Context, cfg config.Config, logger *slog.Logger) error {
	if cfg.MigrateOnStart {
		if err := database.Migrate(cfg.DatabaseURL); err != nil {
			return err
		}
	}
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	catalog, err := app.Catalog()
	if err != nil {
		return err
	}
	if err := departments.Reconcile(ctx, pool, catalog); err != nil {
		return err
	}

	var offered []processes.Definition
	if cfg.SampleProcess {
		offered = append(offered, sample.Definition)
	}
	options := app.Options{
		SessionTTL: cfg.SessionTTL, SessionIdleTTL: cfg.SessionIdleTTL, SetupCode: cfg.SetupCode, SecureCookie: cfg.CookieSecure, TrustedProxies: cfg.TrustedProxies,
		Processes: offered, PublicURL: cfg.PublicURL, Mail: mail.Options{Key: cfg.MailKey, Sandbox: cfg.MailSandbox, AllRecipients: cfg.MailAllRecipients, Microsoft: mail.MicrosoftOptions{
			ClientID: cfg.MicrosoftClientID, ClientSecret: cfg.MicrosoftClientSecret, PublicURL: cfg.PublicURL,
			Sandbox: cfg.MicrosoftSandbox, SandboxLogin: cfg.MicrosoftSandboxLogin,
		}},
	}
	queue, err := jobs.New(pool, logger)
	if err != nil {
		return err
	}
	handler, err := app.NewHTTPHandler(pool, logger, queue, options)
	if err != nil {
		return err
	}
	if err := queue.Start(ctx); err != nil {
		return err
	}
	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("listening", "port", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	var failure error
	select {
	case failure = <-errCh:
	case <-ctx.Done():
	}

	// Docker kills the process after stop_grace_period, which must be longer than this.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), jobs.SoftStop+4*time.Second)
	defer cancel()
	stopped := make(chan error, 1)
	go func() { stopped <- queue.Stop(shutdownCtx) }()
	return errors.Join(failure, srv.Shutdown(shutdownCtx), <-stopped)
}

func newLogger(cfg config.Config) *slog.Logger {
	opts := &slog.HandlerOptions{Level: cfg.LogLevel}
	if cfg.LogFormat == "text" {
		return slog.New(slog.NewTextHandler(os.Stdout, opts))
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, opts))
}
