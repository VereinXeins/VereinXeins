package auth

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/labstack/echo/v4"
	oapimw "github.com/oapi-codegen/echo-middleware"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
)

const (
	CookieName = "ehrenamt_session"
	// All tabs of a browser share the cookie, so a page names the account it was loaded for.
	expectedAccountHeader = "X-Expected-Account"
)

type (
	tokenKey  struct{}
	clientKey struct{}
)

func tokenFrom(ctx context.Context) string {
	t, _ := ctx.Value(tokenKey{}).(string)
	return t
}

func clientFrom(ctx context.Context) Client {
	c, _ := ctx.Value(clientKey{}).(Client)
	return c
}

// Routes an account with a temporary password may still use.
var passwordChangeAllowlist = map[string]bool{
	"/api/health":        true,
	"/api/setup":         true,
	"/api/auth/me":       true,
	"/api/auth/password": true,
	"/api/auth/logout":   true,
}

// Middleware resolves the session cookie into an Account on the request context.
// It never rejects a missing session itself; the OpenAPI security check does that per operation.
func Middleware(svc *Service) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			ctx := context.WithValue(c.Request().Context(), clientKey{}, Client{IP: c.RealIP(), UserAgent: c.Request().UserAgent()})
			c.SetRequest(c.Request().WithContext(ctx))

			cookie, err := c.Cookie(CookieName)
			if err != nil || cookie.Value == "" {
				return next(c)
			}

			a, err := svc.Authenticate(ctx, cookie.Value)
			if err != nil {
				if _, ok := apperr.As(err); ok {
					return next(c)
				}
				return err
			}
			if expected := c.Request().Header.Get(expectedAccountHeader); expected != "" && expected != strconv.FormatInt(a.ID, 10) {
				return apperr.New(apperr.CodeAccountChanged, "In diesem Browser ist inzwischen ein anderes Konto angemeldet. Es wurde nichts gespeichert.")
			}
			if a.MustChangePassword && !passwordChangeAllowlist[c.Path()] {
				return apperr.New(apperr.CodePasswordChangeRequired, "Bitte ändere zuerst dein vorläufiges Passwort.")
			}

			ctx = access.WithAccount(ctx, a)
			ctx = context.WithValue(ctx, tokenKey{}, cookie.Value)
			c.SetRequest(c.Request().WithContext(ctx))
			return next(c)
		}
	}
}

// RequireSession is the OpenAPI AuthenticationFunc for the sessionCookie scheme.
func RequireSession(ctx context.Context, _ *openapi3filter.AuthenticationInput) error {
	c := oapimw.GetEchoContext(ctx)
	if c == nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "missing echo context")
	}
	if _, ok := access.AccountFrom(c.Request().Context()); !ok {
		return &echo.HTTPError{Code: http.StatusUnauthorized, Message: "unauthenticated", Internal: apperr.Unauthenticated()}
	}
	return nil
}

func sessionCookie(s Session, secure bool) string {
	c := http.Cookie{
		Name:     CookieName,
		Value:    s.Token,
		Path:     "/",
		Expires:  s.ExpiresAt,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	}
	return c.String()
}

func clearedCookie(secure bool) string {
	c := http.Cookie{
		Name:     CookieName,
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	}
	return c.String()
}
