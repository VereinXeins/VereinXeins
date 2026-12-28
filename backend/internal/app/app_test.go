package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/app"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/jobs"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/testsupport"
)

type env struct {
	t *testing.T
	// owner bypasses the limited rights of the app, for arranging and inspecting data.
	owner  *pgxpool.Pool
	app    *pgxpool.Pool
	url    string
	tenant uuid.UUID
}

func newEnv(t *testing.T) *env {
	t.Helper()
	return newEnvWith(t, app.Options{SessionTTL: time.Hour})
}

// newHandler leaves the queue idle. Jobs are stored but nobody works on them.
func newHandler(t *testing.T, pool *pgxpool.Pool, opts app.Options) http.Handler {
	t.Helper()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.New(pool, logger)
	if err != nil {
		t.Fatal(err)
	}
	handler, err := app.NewHTTPHandler(pool, logger, queue, opts)
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func newEnvWith(t *testing.T, opts app.Options) *env {
	t.Helper()
	pool, owner := testsupport.NewDatabase(t)
	srv := httptest.NewServer(newHandler(t, pool, opts))
	t.Cleanup(srv.Close)
	return &env{t: t, owner: owner, app: pool, url: srv.URL}
}

type client struct {
	env  *env
	http *http.Client
	// expectedAccount is sent like by a page that was loaded for this account.
	expectedAccount string
}

func (e *env) client() *client {
	jar, _ := cookiejar.New(nil)
	return &client{env: e, http: &http.Client{Jar: jar}}
}

// do sends a request. A path starting with /t/ belongs to the tenant created by setupAdmin.
func (c *client) do(method, path string, body any, out any) int {
	c.env.t.Helper()
	if rest, ok := strings.CutPrefix(path, "/t/"); ok {
		path = tenantPath(c.env.tenant, rest)
	}
	var r io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			c.env.t.Fatal(err)
		}
		r = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, c.env.url+path, r)
	if err != nil {
		c.env.t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.expectedAccount != "" {
		req.Header.Set("X-Expected-Account", c.expectedAccount)
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.env.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, _ := io.ReadAll(res.Body)
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			c.env.t.Fatalf("%s %s: decode %q: %v", method, path, raw, err)
		}
	}
	return res.StatusCode
}

func tenantPath(tenant uuid.UUID, rest string) string {
	return "/api/tenants/" + tenant.String() + "/" + rest
}

func (c *client) mustDo(want int, method, path string, body any, out any) {
	c.env.t.Helper()
	var raw json.RawMessage
	got := c.do(method, path, body, &raw)
	if got != want {
		c.env.t.Fatalf("%s %s: status %d, want %d, body %s", method, path, got, want, raw)
	}
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			c.env.t.Fatal(err)
		}
	}
}

func (c *client) expectError(wantStatus int, wantCode, method, path string, body any) {
	c.env.t.Helper()
	var e api.Error
	if got := c.do(method, path, body, &e); got != wantStatus || e.Code != wantCode {
		c.env.t.Fatalf("%s %s: got %d %q, want %d %q (%s)", method, path, got, e.Code, wantStatus, wantCode, e.Message)
	}
}

const adminPassword = "admin-passwort-1"

func setupRequest(password string) api.SetupRequest {
	return api.SetupRequest{
		TenantName: "TTV Musterhausen", TenantKind: api.Club, Username: "Admin@example.org", DisplayName: "Ada Admin", Password: password,
	}
}

func setupAdmin(t *testing.T, e *env) *client {
	t.Helper()
	admin := e.client()
	var me api.Me
	admin.mustDo(http.StatusCreated, "POST", "/api/setup", setupRequest(adminPassword), &me)
	e.tenant = me.Tenants[0].Id
	return admin
}

func TestSetup(t *testing.T) {
	e := newEnv(t)
	anon := e.client()

	var status api.SetupStatus
	anon.mustDo(http.StatusOK, "GET", "/api/setup", nil, &status)
	if !status.Required {
		t.Fatal("setup should be required on an empty database")
	}

	anon.expectError(http.StatusBadRequest, "invalid", "POST", "/api/setup", setupRequest("kurz"))

	admin := setupAdmin(t, e)

	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	if me.User.Username != "admin@example.org" || !me.User.Operator || len(me.Tenants) != 1 || me.Tenants[0].Role != api.Admin {
		t.Fatalf("unexpected me: %+v", me.User)
	}

	anon.mustDo(http.StatusOK, "GET", "/api/setup", nil, &status)
	if status.Required {
		t.Fatal("setup should no longer be required")
	}
	anon.expectError(http.StatusConflict, "conflict", "POST", "/api/setup", setupRequest(adminPassword))
}

func TestAuthenticationRequired(t *testing.T) {
	e := newEnv(t)
	anon := e.client()
	anon.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
	anon.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/t/users", nil)
	anon.mustDo(http.StatusOK, "GET", "/api/health", nil, nil)
}

func TestLoginLogout(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	c := e.client()

	c.expectError(http.StatusUnauthorized, "unauthenticated", "POST", "/api/auth/login",
		api.LoginRequest{Username: "admin@example.org", Password: "falsch"})
	c.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: " ADMIN@Example.org ", Password: adminPassword}, nil)
	c.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, nil)
	c.mustDo(http.StatusNoContent, "POST", "/api/auth/logout", nil, nil)
	c.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
}

func TestRequestsForAnotherAccountAreRefused(t *testing.T) {
	e := newEnv(t)
	c := setupAdmin(t, e)
	c.expectedAccount = strconv.FormatInt(getMe(c).Id, 10)
	c.mustDo(http.StatusOK, "GET", "/t/areas", nil, nil)

	var created api.UserWithTemporaryPassword
	c.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{Username: "zoe@example.org", DisplayName: "Zoe", Role: api.Contributor, Departments: []api.Department{}, AreaIds: []int64{}}, &created)
	otherTab := &client{env: e, http: c.http}
	otherTab.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "zoe@example.org", Password: *created.TemporaryPassword}, nil)

	c.expectError(http.StatusConflict, "account_changed", "GET", "/api/auth/me", nil)
	c.expectError(http.StatusConflict, "account_changed", "GET", "/t/areas", nil)
	c.expectError(http.StatusConflict, "account_changed", "PUT", "/api/auth/display-name", api.ChangeDisplayNameRequest{Version: 1, DisplayName: "Ada Neu"})
	c.expectError(http.StatusConflict, "account_changed", "POST", "/api/auth/logout", nil)
	if name := getMe(otherTab).DisplayName; name != "Zoe" {
		t.Errorf("the other account is now called %q", name)
	}

	c.expectedAccount = "keine Zahl"
	c.expectError(http.StatusConflict, "account_changed", "GET", "/api/auth/me", nil)
}

func TestLoginLockout(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	c := e.client()

	for range 8 {
		c.do("POST", "/api/auth/login", api.LoginRequest{Username: "admin@example.org", Password: "falsch"}, nil)
	}
	c.expectError(http.StatusTooManyRequests, "rate_limited", "POST", "/api/auth/login",
		api.LoginRequest{Username: "admin@example.org", Password: adminPassword})
}

func TestSessionRecordsClientIP(t *testing.T) {
	tests := map[string]struct {
		trusted []*net.IPNet
		want    string
	}{
		"trusted proxy":   {trusted: []*net.IPNet{{IP: net.IPv4(127, 0, 0, 0).To4(), Mask: net.CIDRMask(8, 32)}}, want: "203.0.113.7"},
		"no proxy set up": {want: "127.0.0.1"},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			e := newEnvWith(t, app.Options{SessionTTL: time.Hour, TrustedProxies: tt.trusted})
			setupAdmin(t, e)

			req, err := http.NewRequest("POST", e.url+"/api/auth/login", strings.NewReader(`{"username":"admin@example.org","password":"`+adminPassword+`"}`))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Content-Type", "application/json")
			// The left entry is what a client could forge; only the entry added by the proxy counts.
			req.Header.Set("X-Forwarded-For", "198.51.100.1, 203.0.113.7")
			res, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			_ = res.Body.Close()
			if res.StatusCode != http.StatusOK {
				t.Fatalf("login status %d", res.StatusCode)
			}

			var ip string
			if err := e.owner.QueryRow(context.Background(), "SELECT ip FROM sessions ORDER BY created_at DESC LIMIT 1").Scan(&ip); err != nil {
				t.Fatal(err)
			}
			if ip != tt.want {
				t.Errorf("ip = %q, want %q", ip, tt.want)
			}
		})
	}
}

func TestContributorFlowAndAreaSeparation(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	var clubA, clubB api.Area
	admin.mustDo(http.StatusCreated, "POST", "/t/areas", api.AreaInput{Name: "TTV Musterhausen"}, &clubA)
	admin.mustDo(http.StatusCreated, "POST", "/t/areas", api.AreaInput{Name: "TTC Nachbardorf"}, &clubB)
	admin.expectError(http.StatusConflict, "conflict", "POST", "/t/areas", api.AreaInput{Name: "ttv musterhausen"})
	admin.mustDo(http.StatusCreated, "POST", fmt.Sprintf("/t/areas/%d/offices", clubB.Id), api.OfficeInput{Name: "Kassenwart"}, nil)

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "berta@example.org", DisplayName: "Berta Beispiel", Role: api.Contributor, Departments: []api.Department{}, AreaIds: []int64{clubA.Id},
	}, &created)
	if !created.User.MustChangePassword || created.TemporaryPassword == nil {
		t.Fatalf("new user should get a temporary password: %+v", created)
	}

	berta := e.client()
	var me api.Me
	berta.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "berta@example.org", Password: *created.TemporaryPassword}, &me)
	if !me.User.MustChangePassword {
		t.Fatal("login with temporary password should require a change")
	}
	berta.expectError(http.StatusForbidden, "password_change_required", "GET", "/t/areas", nil)
	berta.mustDo(http.StatusNoContent, "PUT", "/api/auth/password", api.ChangePasswordRequest{
		CurrentPassword: *created.TemporaryPassword, NewPassword: "bertas-neues-passwort",
	}, nil)

	var visible []api.Area
	berta.mustDo(http.StatusOK, "GET", "/t/areas", nil, &visible)
	if len(visible) != 1 || visible[0].Id != clubA.Id {
		t.Fatalf("contributor should only see club A, got %+v", visible)
	}
	berta.mustDo(http.StatusOK, "GET", fmt.Sprintf("/t/areas/%d/offices", clubA.Id), nil, nil)
	berta.expectError(http.StatusForbidden, "forbidden", "GET", fmt.Sprintf("/t/areas/%d/offices", clubB.Id), nil)
	berta.expectError(http.StatusForbidden, "forbidden", "POST", "/t/areas", api.AreaInput{Name: "Eigener Verein"})
	berta.expectError(http.StatusForbidden, "forbidden", "GET", "/t/users", nil)
	berta.expectError(http.StatusForbidden, "forbidden", "GET", "/t/audit", nil)

	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/areas/%d", clubA.Id), api.UpdateAreaRequest{Version: clubA.Version, Name: clubA.Name, Active: false}, nil)
	berta.mustDo(http.StatusOK, "GET", "/t/areas", nil, &visible)
	if len(visible) != 0 {
		t.Fatalf("inactive areas must disappear for contributors, got %+v", visible)
	}

	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", created.User.Id), api.UpdateUserRequest{
		Version:     created.User.Version,
		DisplayName: "Berta Beispiel", Role: api.Contributor, Active: false, Departments: []api.Department{}, AreaIds: []int64{clubA.Id},
	}, nil)
	berta.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
}

func TestOffices(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	var area api.Area
	admin.mustDo(http.StatusCreated, "POST", "/t/areas", api.AreaInput{Name: "Bezirk Mittelbaden"}, &area)
	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)

	path := fmt.Sprintf("/t/areas/%d/offices", area.Id)
	var office api.Office
	admin.mustDo(http.StatusCreated, "POST", path, api.OfficeInput{Name: "Spielleiter", HolderId: &me.User.Id}, &office)
	if office.Holder == nil || office.Holder.DisplayName != "Ada Admin" {
		t.Fatalf("holder not resolved: %+v", office)
	}
	admin.expectError(http.StatusBadRequest, "invalid", "POST", path,
		api.OfficeInput{Name: "Jugendwart", HolderId: &me.User.Id, DeputyId: &me.User.Id})
	missing := int64(999_999)
	admin.expectError(http.StatusBadRequest, "invalid", "POST", path, api.OfficeInput{Name: "Pressewart", HolderId: &missing})

	var updated api.Office
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/offices/%d", office.Id), api.UpdateOfficeRequest{Version: office.Version, Name: "Spielleiter Herren"}, &updated)
	if updated.Holder != nil || updated.Name != "Spielleiter Herren" {
		t.Fatalf("holder should be cleared: %+v", updated)
	}
	admin.mustDo(http.StatusNoContent, "DELETE", fmt.Sprintf("/t/offices/%d", office.Id), nil, nil)

	var offices []api.Office
	admin.mustDo(http.StatusOK, "GET", path, nil, &offices)
	if len(offices) != 0 {
		t.Fatalf("office should be deleted, got %+v", offices)
	}
}

func TestLastAdminIsProtected(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	var me api.Me
	admin.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)

	admin.expectError(http.StatusConflict, "conflict", "PUT", fmt.Sprintf("/t/users/%d", me.User.Id), api.UpdateUserRequest{
		Version: 1, DisplayName: "Ada Admin", Role: api.Contributor, Active: true, Departments: []api.Department{}, AreaIds: []int64{},
	})
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", fmt.Sprintf("/t/users/%d", me.User.Id), api.UpdateUserRequest{
		Version: 1, DisplayName: "Ada Admin", Role: api.Admin, Active: false, Departments: []api.Department{}, AreaIds: []int64{},
	})
}

func TestPasswordResetEndsSessions(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)

	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "carl@example.org", DisplayName: "Carl", Role: api.Admin, Departments: []api.Department{}, AreaIds: []int64{},
	}, &created)
	carl := e.client()
	carl.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "carl@example.org", Password: *created.TemporaryPassword}, nil)

	var reset api.UserWithTemporaryPassword
	admin.mustDo(http.StatusOK, "POST", fmt.Sprintf("/t/users/%d/password-reset", created.User.Id), nil, &reset)
	carl.expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/api/auth/me", nil)
	carl.expectError(http.StatusUnauthorized, "unauthenticated", "POST", "/api/auth/login",
		api.LoginRequest{Username: "carl@example.org", Password: *created.TemporaryPassword})
	carl.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "carl@example.org", Password: *reset.TemporaryPassword}, nil)
}

func TestAuditLog(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	admin.mustDo(http.StatusCreated, "POST", "/t/areas", api.AreaInput{Name: "TTV Musterhausen"}, nil)

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if len(page.Entries) != 1 || page.Entries[0].Action != "area.created" || page.NextBefore == nil {
		t.Fatalf("unexpected first page: %+v", page)
	}
	if page.Entries[0].ActorName != "Ada Admin" {
		t.Fatalf("actor not recorded: %+v", page.Entries[0])
	}
	admin.mustDo(http.StatusOK, "GET", fmt.Sprintf("/t/audit?limit=1&before=%d", *page.NextBefore), nil, &page)
	if len(page.Entries) != 1 || page.Entries[0].Action != "setup.completed" {
		t.Fatalf("unexpected second page: %+v", page)
	}

	ctx := context.Background()
	if _, err := e.owner.Exec(ctx, "UPDATE audit_log SET summary = 'manipuliert'"); err == nil {
		t.Fatal("audit_log must reject UPDATE")
	}
	if _, err := e.owner.Exec(ctx, "DELETE FROM audit_log"); err == nil {
		t.Fatal("audit_log must reject DELETE")
	}
}

func TestSetupCode(t *testing.T) {
	e := newEnvWith(t, app.Options{SessionTTL: time.Hour, SetupCode: "geheimer-code"})
	anon := e.client()

	var status api.SetupStatus
	anon.mustDo(http.StatusOK, "GET", "/api/setup", nil, &status)
	if !status.Required || !status.CodeRequired {
		t.Fatalf("setup should ask for the code: %+v", status)
	}

	wrong, right := "falsch", "geheimer-code"
	req := setupRequest(adminPassword)
	anon.expectError(http.StatusForbidden, "forbidden", "POST", "/api/setup", req)
	req.SetupCode = &wrong
	anon.expectError(http.StatusForbidden, "forbidden", "POST", "/api/setup", req)
	req.SetupCode = &right
	anon.mustDo(http.StatusCreated, "POST", "/api/setup", req, nil)

	anon.mustDo(http.StatusOK, "GET", "/api/setup", nil, &status)
	if status.Required || status.CodeRequired {
		t.Fatalf("setup should be finished: %+v", status)
	}
}

func TestLoginLockoutHoldsForParallelRequests(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)

	var checked atomic.Int32
	var wg sync.WaitGroup
	for range 25 {
		wg.Go(func() {
			res, err := http.Post(e.url+"/api/auth/login", "application/json", strings.NewReader(`{"username":"admin@example.org","password":"falsch"}`))
			if err != nil {
				t.Error(err)
				return
			}
			_ = res.Body.Close()
			if res.StatusCode == http.StatusUnauthorized {
				checked.Add(1)
			}
		})
	}
	wg.Wait()
	if checked.Load() != 8 {
		t.Fatalf("%d passwords were checked, want 8", checked.Load())
	}
}

func TestPasswordChangeIsRateLimited(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	for range 8 {
		admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/api/auth/password",
			api.ChangePasswordRequest{CurrentPassword: "falsch", NewPassword: "neues-passwort-1"})
	}
	admin.expectError(http.StatusTooManyRequests, "rate_limited", "PUT", "/api/auth/password",
		api.ChangePasswordRequest{CurrentPassword: adminPassword, NewPassword: "neues-passwort-1"})
}

// The password changes while the request is between checking it and starting the session.
func TestLoginFailsIfPasswordChangesMeanwhile(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	ctx := context.Background()

	tx, err := e.owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "UPDATE users SET password_hash = 'reset' WHERE username = 'admin@example.org'"); err != nil {
		t.Fatal(err)
	}

	login := loginWaitingForLock(t, e)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if got := (<-login).status; got != http.StatusUnauthorized {
		t.Fatalf("login with the replaced password: status %d, want 401", got)
	}
}

func TestCrossOriginRequestsAreRejected(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	for site, want := range map[string]int{"same-origin": http.StatusOK, "same-site": http.StatusForbidden, "cross-site": http.StatusForbidden} {
		req, err := http.NewRequest("POST", e.url+"/api/auth/login", strings.NewReader(`{"username":"admin@example.org","password":"`+adminPassword+`"}`))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Sec-Fetch-Site", site)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != want {
			t.Errorf("%s: status %d, want %d", site, res.StatusCode, want)
		}
		if got := res.Header.Get("Cache-Control"); got != "no-store" {
			t.Errorf("%s: Cache-Control %q, want no-store", site, got)
		}
	}
}

func TestLoginKeepsLaterAttempts(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	ctx := context.Background()

	tx, err := e.owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "SELECT 1 FROM users WHERE username = 'admin@example.org' FOR UPDATE"); err != nil {
		t.Fatal(err)
	}
	login := loginWaitingForLock(t, e)
	if _, err := e.owner.Exec(ctx, "INSERT INTO login_failures (username, ip) VALUES ('admin@example.org', '203.0.113.7')"); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if got := (<-login).status; got != http.StatusOK {
		t.Fatalf("login status %d, want 200", got)
	}

	var attempts int
	if err := e.owner.QueryRow(ctx, "SELECT count(*) FROM login_failures WHERE username = 'admin@example.org'").Scan(&attempts); err != nil {
		t.Fatal(err)
	}
	if attempts != 1 {
		t.Fatalf("%d attempts counted, want only the later one", attempts)
	}
}

func TestLoginReturnsCurrentRole(t *testing.T) {
	e := newEnv(t)
	setupAdmin(t, e)
	ctx := context.Background()

	tx, err := e.owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "SELECT 1 FROM users WHERE username = 'admin@example.org' FOR UPDATE"); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "UPDATE memberships SET role = 'contributor'"); err != nil {
		t.Fatal(err)
	}
	login := loginWaitingForLock(t, e)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	got := <-login
	if got.status != http.StatusOK || len(got.me.Tenants) != 1 || got.me.Tenants[0].Role != api.Contributor {
		t.Fatalf("login: status %d, tenants %+v, want 200 and contributor", got.status, got.me.Tenants)
	}
}

type loginResult struct {
	status int
	me     api.Me
}

// loginWaitingForLock signs in as admin in the background and returns once that login waits for a database lock.
func loginWaitingForLock(t *testing.T, e *env) <-chan loginResult {
	t.Helper()
	result := make(chan loginResult, 1)
	go func() {
		res, err := http.Post(e.url+"/api/auth/login", "application/json", strings.NewReader(`{"username":"admin@example.org","password":"`+adminPassword+`"}`))
		if err != nil {
			result <- loginResult{}
			return
		}
		defer func() { _ = res.Body.Close() }()
		got := loginResult{status: res.StatusCode}
		_ = json.NewDecoder(res.Body).Decode(&got.me)
		result <- got
	}()

	waitForBlocked(t, e, 1)
	return result
}

// waitForBlocked returns once n database sessions of the test wait for a lock.
func waitForBlocked(t *testing.T, e *env, n int) {
	t.Helper()
	blocked := 0
	for range 200 {
		if err := e.owner.QueryRow(context.Background(), `SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'`).Scan(&blocked); err != nil {
			t.Fatal(err)
		}
		if blocked >= n {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("%d requests wait for a lock, want %d", blocked, n)
}
