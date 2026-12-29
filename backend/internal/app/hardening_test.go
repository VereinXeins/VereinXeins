package app_test

import (
	"fmt"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
)

func (e *env) exec(sql string) {
	e.t.Helper()
	if _, err := e.owner.Exec(e.t.Context(), sql); err != nil {
		e.t.Fatal(err)
	}
}

func loginFrom(t *testing.T, e *env, ip, password string) int {
	t.Helper()
	req, err := http.NewRequest("POST", e.url+"/api/auth/login", strings.NewReader(`{"username":"admin@example.org","password":"`+password+`"}`))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Forwarded-For", ip)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	return res.StatusCode
}

func TestLoginLockoutLeavesOtherAddressesAlone(t *testing.T) {
	loopback := []*net.IPNet{{IP: net.IPv4(127, 0, 0, 0).To4(), Mask: net.CIDRMask(8, 32)}}
	e := newEnvWith(t, app.Options{SessionTTL: time.Hour, TrustedProxies: loopback})
	setupAdmin(t, e)

	for range 8 {
		loginFrom(t, e, "198.51.100.1", "falsch")
	}
	if got := loginFrom(t, e, "198.51.100.1", adminPassword); got != http.StatusTooManyRequests {
		t.Fatalf("the guessing address got %d, want 429", got)
	}
	if got := loginFrom(t, e, "203.0.113.7", adminPassword); got != http.StatusOK {
		t.Fatalf("the owner at another address got %d, want 200", got)
	}
}

func TestSessionEndsWhenUnused(t *testing.T) {
	e := newEnvWith(t, app.Options{SessionTTL: 24 * time.Hour, SessionIdleTTL: 3 * time.Hour})
	c := setupAdmin(t, e)

	e.exec(`UPDATE sessions SET last_seen_at = now() - interval '2 hours'`)
	c.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, nil)
	var idle time.Duration
	if err := e.owner.QueryRow(t.Context(), `SELECT now() - last_seen_at FROM sessions`).Scan(&idle); err != nil {
		t.Fatal(err)
	}
	if idle > time.Minute {
		t.Fatalf("using the session should count as seen, idle for %s", idle)
	}

	e.exec(`UPDATE sessions SET last_seen_at = now() - interval '4 hours'`)
	c.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
}

func TestTemporaryPasswordExpires(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{Username: "zoe@example.org", DisplayName: "Zoe", Role: api.Contributor, Departments: []api.Department{}, AreaIds: []int64{}}, &created)
	login := api.LoginRequest{Username: "zoe@example.org", Password: *created.TemporaryPassword}

	e.exec(`UPDATE users SET password_set_at = now() - interval '6 days' WHERE username = 'zoe@example.org'`)
	e.client().mustDo(http.StatusOK, "POST", "/api/auth/login", login, nil)

	e.exec(`UPDATE users SET password_set_at = now() - interval '8 days'`)
	e.client().expectError(http.StatusForbidden, "forbidden", "POST", "/api/auth/login", login)
	e.client().mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "admin@example.org", Password: adminPassword}, nil)

	var reset api.UserWithTemporaryPassword
	admin.mustDo(http.StatusOK, "POST", fmt.Sprintf("/t/users/%d/password-reset", created.User.Id), nil, &reset)
	e.client().mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "zoe@example.org", Password: *reset.TemporaryPassword}, nil)
}

func TestPublicRoutesAreRateLimited(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	c := e.client()
	for range 30 {
		c.mustDo(http.StatusOK, "POST", publicPath(e.tenant, ""), api.SurveyTokenRequest{Token: s.token}, nil)
	}
	c.expectError(http.StatusTooManyRequests, "rate_limited", "POST", publicPath(e.tenant, ""), api.SurveyTokenRequest{Token: s.token})
	s.sven.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, nil)
}

func TestSurveyStopsTakingAnswers(t *testing.T) {
	e := newEnv(t)
	s := startSurvey(t, e, nil)
	e.exec(`INSERT INTO surveys.answers (id, tenant_id, survey_id, name, email, content, received_at)
		SELECT gen_random_uuid(), tenant_id, id, 'Gast', 'gast@example.org', '[]', now() FROM surveys.surveys, generate_series(1, 4999)`)

	s.answer("Ada Admin", "ada@example.org", s.option(0))
	e.client().expectError(http.StatusConflict, "conflict", "POST", publicPath(e.tenant, "/response"), answer(s.token, "Ben", "ben@example.org", s.option(0)))
}
