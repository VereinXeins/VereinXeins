package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port        string
	DatabaseURL string
	LogFormat   string
	LogLevel    slog.Level
	SessionTTL  time.Duration
	// SessionIdleTTL ends a session that was not used for this long.
	SessionIdleTTL time.Duration
	SetupCode      string
	CookieSecure   bool
	// MigrateOnStart is off where migrations run as a separate step with their own database role.
	MigrateOnStart bool
	TrustedProxies []*net.IPNet
	// SampleProcess offers an invented process to try out runs locally.
	SampleProcess bool
	// MailKey encrypts the passwords of the mailboxes of the clubs.
	MailKey string
	// MailSandbox is a local test server that takes all mails. It must stay empty in production.
	MailSandbox string
	// MailAllRecipients must stay off until real members use the app. Then mails only go to accounts of the club.
	MailAllRecipients bool
	// PublicURL is the address of the app in the browser.
	PublicURL string
	// MicrosoftClientID and MicrosoftClientSecret belong to the registration of the app at Microsoft.
	MicrosoftClientID, MicrosoftClientSecret string
	// MicrosoftSandbox is a local imitation of Microsoft, which the browser reaches at MicrosoftSandboxLogin.
	// Both must stay empty in production.
	MicrosoftSandbox, MicrosoftSandboxLogin string
}

func Load() (Config, error) {
	cfg := Config{
		Port:        getenv("PORT", "8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		LogFormat:   getenv("LOG_FORMAT", "json"),
		SetupCode:   os.Getenv("SETUP_CODE"),
		MailKey:     os.Getenv("MAIL_KEY"),
		MailSandbox: os.Getenv("MAIL_SANDBOX"),
		PublicURL:   os.Getenv("PUBLIC_URL"),

		MicrosoftClientID:     os.Getenv("MICROSOFT_CLIENT_ID"),
		MicrosoftClientSecret: os.Getenv("MICROSOFT_CLIENT_SECRET"),
		MicrosoftSandbox:      os.Getenv("MICROSOFT_SANDBOX"),
		MicrosoftSandboxLogin: os.Getenv("MICROSOFT_SANDBOX_LOGIN"),
	}

	if cfg.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is required")
	}
	if cfg.LogFormat != "json" && cfg.LogFormat != "text" {
		return Config{}, fmt.Errorf("LOG_FORMAT must be json or text, got %q", cfg.LogFormat)
	}
	if err := cfg.LogLevel.UnmarshalText([]byte(strings.ToUpper(getenv("LOG_LEVEL", "info")))); err != nil {
		return Config{}, fmt.Errorf("LOG_LEVEL: %w", err)
	}

	ttl, err := time.ParseDuration(getenv("SESSION_TTL", "720h"))
	if err != nil || ttl <= 0 {
		return Config{}, fmt.Errorf("SESSION_TTL must be a positive duration like 720h, got %q", os.Getenv("SESSION_TTL"))
	}
	cfg.SessionTTL = ttl

	cfg.SessionIdleTTL, err = time.ParseDuration(getenv("SESSION_IDLE_TTL", "336h"))
	if err != nil || cfg.SessionIdleTTL <= 0 {
		return Config{}, fmt.Errorf("SESSION_IDLE_TTL must be a positive duration like 336h, got %q", os.Getenv("SESSION_IDLE_TTL"))
	}

	secure, err := strconv.ParseBool(getenv("COOKIE_SECURE", "true"))
	if err != nil {
		return Config{}, fmt.Errorf("COOKIE_SECURE: %w", err)
	}
	cfg.CookieSecure = secure

	cfg.MigrateOnStart, err = strconv.ParseBool(getenv("MIGRATE_ON_START", "true"))
	if err != nil {
		return Config{}, fmt.Errorf("MIGRATE_ON_START: %w", err)
	}

	cfg.SampleProcess, err = strconv.ParseBool(getenv("SAMPLE_PROCESS", "false"))
	if err != nil {
		return Config{}, fmt.Errorf("SAMPLE_PROCESS: %w", err)
	}

	cfg.MailAllRecipients, err = strconv.ParseBool(getenv("MAIL_ALL_RECIPIENTS", "false"))
	if err != nil {
		return Config{}, fmt.Errorf("MAIL_ALL_RECIPIENTS: %w", err)
	}

	for cidr := range strings.SplitSeq(os.Getenv("TRUSTED_PROXIES"), ",") {
		if cidr = strings.TrimSpace(cidr); cidr == "" {
			continue
		}
		_, network, err := net.ParseCIDR(cidr)
		if err != nil {
			return Config{}, fmt.Errorf("TRUSTED_PROXIES: %w", err)
		}
		cfg.TrustedProxies = append(cfg.TrustedProxies, network)
	}

	if err := cfg.checkSandboxes(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// checkSandboxes keeps the local stand-ins away from a public server: they skip encryption and login for mails.
func (c Config) checkSandboxes() error {
	public := c.CookieSecure || strings.HasPrefix(strings.ToLower(c.PublicURL), "https://")
	if !public {
		return nil
	}
	for name, value := range map[string]string{
		"MAIL_SANDBOX": c.MailSandbox, "MICROSOFT_SANDBOX": c.MicrosoftSandbox, "MICROSOFT_SANDBOX_LOGIN": c.MicrosoftSandboxLogin,
	} {
		if value != "" {
			return fmt.Errorf("%s is only for local development: it needs COOKIE_SECURE=false and a PUBLIC_URL without https", name)
		}
	}
	return nil
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
