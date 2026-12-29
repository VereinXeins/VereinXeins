package httpapi

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	oapimw "github.com/oapi-codegen/echo-middleware"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/clientip"
)

type Options struct {
	Logger *slog.Logger
	Server api.StrictServerInterface
	// Session resolves the caller before validation; Authenticate enforces the spec's security requirements.
	Session        echo.MiddlewareFunc
	Authenticate   openapi3filter.AuthenticationFunc
	TrustedProxies []*net.IPNet
}

func New(opts Options) (*echo.Echo, error) {
	spec, err := api.GetSwagger()
	if err != nil {
		return nil, fmt.Errorf("load openapi spec: %w", err)
	}
	spec.Servers = nil

	e := echo.New()
	e.HideBanner = true
	e.HidePort = true
	e.IPExtractor = clientIP(opts.TrustedProxies)
	e.HTTPErrorHandler = errorHandler(opts.Logger)

	e.Use(middleware.Recover())
	e.Use(middleware.RequestID())
	e.Use(requestLogger(opts.Logger))
	e.Use(noStore)
	e.Use(rejectCrossOrigin())
	e.Use(middleware.BodyLimit("1M"))
	e.Use(limitPublic())
	e.Use(opts.Session)
	e.Use(oapimw.OapiRequestValidatorWithOptions(spec, &oapimw.Options{
		Options:      openapi3filter.Options{AuthenticationFunc: opts.Authenticate},
		ErrorHandler: func(_ echo.Context, err *echo.HTTPError) error { return err },
	}))

	api.RegisterHandlers(e, api.NewStrictHandler(opts.Server, nil))
	return e, nil
}

// noStore keeps personal data out of browser and proxy caches.
func noStore(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		c.Response().Header().Set(echo.HeaderCacheControl, "no-store")
		return next(c)
	}
}

// rejectCrossOrigin covers what SameSite=Strict does not: sibling subdomains count as the same site.
func rejectCrossOrigin() echo.MiddlewareFunc {
	protection := http.NewCrossOriginProtection()
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if err := protection.Check(c.Request()); err != nil {
				return apperr.Forbidden("Anfragen von anderen Webseiten sind nicht erlaubt.")
			}
			return next(c)
		}
	}
}

// limitPublic slows down whoever holds a general link: these routes need no account and every answer is stored.
// The burst leaves room for a club evening where many members answer through one connection.
func limitPublic() echo.MiddlewareFunc {
	return middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Skipper: func(c echo.Context) bool { return !strings.HasPrefix(c.Request().URL.Path, "/api/public/") },
		Store: middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{
			Rate: 0.5, Burst: 30, ExpiresIn: 10 * time.Minute,
		}),
		IdentifierExtractor: func(c echo.Context) (string, error) { return clientip.LimitKey(c.RealIP()), nil },
		DenyHandler: func(echo.Context, string, error) error {
			return apperr.New(apperr.CodeRateLimited, "Zu viele Anfragen. Bitte versuche es in einer Minute noch einmal.")
		},
	})
}

// clientIP ignores X-Forwarded-For unless a trusted reverse proxy is configured, so clients cannot spoof their IP.
func clientIP(trustedProxies []*net.IPNet) echo.IPExtractor {
	if len(trustedProxies) == 0 {
		return echo.ExtractIPDirect()
	}
	opts := []echo.TrustOption{echo.TrustLoopback(false), echo.TrustLinkLocal(false), echo.TrustPrivateNet(false)}
	for _, network := range trustedProxies {
		opts = append(opts, echo.TrustIPRange(network))
	}
	return echo.ExtractIPFromXFFHeader(opts...)
}

var statusByCode = map[apperr.Code]int{
	apperr.CodeInvalid:                http.StatusBadRequest,
	apperr.CodeUnauthenticated:        http.StatusUnauthorized,
	apperr.CodeForbidden:              http.StatusForbidden,
	apperr.CodeNotFound:               http.StatusNotFound,
	apperr.CodeConflict:               http.StatusConflict,
	apperr.CodeOutdated:               http.StatusConflict,
	apperr.CodeRateLimited:            http.StatusTooManyRequests,
	apperr.CodePasswordChangeRequired: http.StatusForbidden,
	apperr.CodeAccountChanged:         http.StatusConflict,
}

func errorHandler(logger *slog.Logger) echo.HTTPErrorHandler {
	return func(err error, c echo.Context) {
		if c.Response().Committed {
			return
		}
		status, body := toResponse(err)
		if status >= http.StatusInternalServerError {
			logger.ErrorContext(c.Request().Context(), "request failed", "error", err, "route", c.Path())
		}
		if writeErr := c.JSON(status, body); writeErr != nil {
			logger.ErrorContext(c.Request().Context(), "write error response", "error", writeErr)
		}
	}
}

func toResponse(err error) (int, api.Error) {
	if appErr, ok := apperr.As(err); ok {
		return statusByCode[appErr.Code], api.Error{Code: string(appErr.Code), Message: appErr.Message}
	}

	var httpErr *echo.HTTPError
	if errors.As(err, &httpErr) {
		switch {
		case httpErr.Code == http.StatusNotFound:
			return http.StatusNotFound, api.Error{Code: string(apperr.CodeNotFound), Message: "Nicht gefunden."}
		case httpErr.Code == http.StatusMethodNotAllowed:
			return http.StatusMethodNotAllowed, api.Error{Code: "method_not_allowed", Message: "Methode nicht erlaubt."}
		case httpErr.Code == http.StatusRequestEntityTooLarge:
			return httpErr.Code, api.Error{Code: string(apperr.CodeInvalid), Message: "Die Anfrage ist zu groß."}
		case httpErr.Code < http.StatusInternalServerError:
			return http.StatusBadRequest, api.Error{Code: string(apperr.CodeInvalid), Message: fmt.Sprintf("Ungültige Anfrage: %v", httpErr.Message)}
		}
	}

	return http.StatusInternalServerError, api.Error{Code: "internal", Message: "Interner Fehler. Bitte später erneut versuchen."}
}

func requestLogger(logger *slog.Logger) echo.MiddlewareFunc {
	return middleware.RequestLoggerWithConfig(middleware.RequestLoggerConfig{
		LogMethod:    true,
		LogStatus:    true,
		LogLatency:   true,
		LogRequestID: true,
		LogError:     true,
		HandleError:  true,
		LogValuesFunc: func(c echo.Context, v middleware.RequestLoggerValues) error {
			logger.LogAttrs(c.Request().Context(), slog.LevelInfo, "request",
				slog.String("method", v.Method),
				slog.String("route", c.Path()),
				slog.Int("status", v.Status),
				slog.Duration("latency", v.Latency),
				slog.String("request_id", v.RequestID),
			)
			return nil
		},
	})
}
