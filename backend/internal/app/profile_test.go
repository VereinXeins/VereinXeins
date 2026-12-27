package app_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
)

const picturePath = "/api/auth/picture"

var (
	jpegPicture = append([]byte("\xFF\xD8\xFF\xE0"), "jpeg-bild"...)
	pngPicture  = append([]byte("\x89PNG\r\n\x1a\n"), "png-bild"...)
	webpPicture = []byte("RIFF\x10\x00\x00\x00WEBPVP8 webp-bild")
)

func (c *client) sendPicture(data []byte) (int, api.Error) {
	c.env.t.Helper()
	req, err := http.NewRequest("PUT", c.env.url+picturePath, bytes.NewReader(data))
	if err != nil {
		c.env.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	res, err := c.http.Do(req)
	if err != nil {
		c.env.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	var e api.Error
	if res.StatusCode != http.StatusNoContent {
		if err := json.NewDecoder(res.Body).Decode(&e); err != nil {
			c.env.t.Fatal(err)
		}
	}
	return res.StatusCode, e
}

func (c *client) mustSavePicture(data []byte) {
	c.env.t.Helper()
	if status, e := c.sendPicture(data); status != http.StatusNoContent {
		c.env.t.Fatalf("save picture: status %d, %s", status, e.Message)
	}
}

func (c *client) picture() (*http.Response, []byte) {
	c.env.t.Helper()
	res, err := c.http.Get(c.env.url + picturePath)
	if err != nil {
		c.env.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		c.env.t.Fatal(err)
	}
	return res, data
}

func getMe(c *client) api.CurrentUser {
	c.env.t.Helper()
	var me api.Me
	c.mustDo(http.StatusOK, "GET", "/api/auth/me", nil, &me)
	return me.User
}

func TestOwnPictureIsSavedReplacedAndRemoved(t *testing.T) {
	e := newEnv(t)
	c := setupAdmin(t, e)
	c.expectError(http.StatusNotFound, "not_found", "GET", picturePath, nil)
	if getMe(c).PictureUpdatedAt != nil {
		t.Error("new accounts have no picture")
	}

	for contentType, data := range map[string][]byte{"image/jpeg": jpegPicture, "image/png": pngPicture, "image/webp": webpPicture} {
		c.mustSavePicture(data)
		res, got := c.picture()
		if res.StatusCode != http.StatusOK || !bytes.Equal(got, data) {
			t.Errorf("%s: status %d, got %q", contentType, res.StatusCode, got)
		}
		if h := res.Header; h.Get("Content-Type") != contentType || h.Get("X-Content-Type-Options") != "nosniff" || h.Get("Cache-Control") != "no-store" {
			t.Errorf("%s: unexpected headers %v", contentType, h)
		}
	}
	if getMe(c).PictureUpdatedAt == nil {
		t.Error("me should tell that there is a picture")
	}

	c.mustDo(http.StatusNoContent, "DELETE", picturePath, nil, nil)
	c.mustDo(http.StatusNoContent, "DELETE", picturePath, nil, nil)
	c.expectError(http.StatusNotFound, "not_found", "GET", picturePath, nil)
	if getMe(c).PictureUpdatedAt != nil {
		t.Error("the picture should be gone")
	}
	if changed, deleted := auditCount(e, "user.picture_changed"), auditCount(e, "user.picture_deleted"); changed != 3 || deleted != 1 {
		t.Errorf("recorded %d changes and %d deletions, want 3 and 1", changed, deleted)
	}
}

func TestSamePictureIsNotRecordedAgain(t *testing.T) {
	e := newEnv(t)
	c := setupAdmin(t, e)
	c.mustSavePicture(pngPicture)
	c.mustSavePicture(pngPicture)
	if n := auditCount(e, "user.picture_changed"); n != 1 {
		t.Errorf("recorded %d changes, want 1", n)
	}
}

func TestPictureInputIsValidated(t *testing.T) {
	e := newEnv(t)
	c := setupAdmin(t, e)
	padded := func(size int) []byte { return append(bytes.Clone(jpegPicture), make([]byte, size-len(jpegPicture))...) }

	for name, tt := range map[string]struct {
		data   []byte
		status int
	}{
		"empty":           {nil, http.StatusBadRequest},
		"svg":             {[]byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`), http.StatusBadRequest},
		"html":            {[]byte("<!doctype html><script>alert(1)</script>"), http.StatusBadRequest},
		"gif":             {[]byte("GIF89a..."), http.StatusBadRequest},
		"too large":       {padded(200<<10 + 1), http.StatusBadRequest},
		"over body limit": {padded(2 << 20), http.StatusRequestEntityTooLarge},
	} {
		if status, e := c.sendPicture(tt.data); status != tt.status || e.Code != "invalid" {
			t.Errorf("%s: got %d %q, want %d invalid", name, status, e.Code, tt.status)
		}
	}
	c.expectError(http.StatusNotFound, "not_found", "GET", picturePath, nil)
	c.mustSavePicture(padded(200 << 10))
}

func TestPicturesOfOthersAreNotReadable(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, _ := signIn(admin, "berta", api.Contributor)
	berta.mustSavePicture(pngPicture)

	admin.expectError(http.StatusNotFound, "not_found", "GET", picturePath, nil)
	admin.mustSavePicture(jpegPicture)
	admin.mustDo(http.StatusNoContent, "DELETE", picturePath, nil, nil)
	if _, data := berta.picture(); !bytes.Equal(data, pngPicture) {
		t.Errorf("the picture of someone else changed: %q", data)
	}
}

func TestProfileNeedsASessionAndAnOwnPassword(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/t/users", api.CreateUserRequest{
		Username: "berta@example.org", DisplayName: "Berta", Role: api.Contributor, Departments: []api.Department{}, AreaIds: []int64{},
	}, &created)
	temporary := e.client()
	temporary.mustDo(http.StatusOK, "POST", "/api/auth/login", api.LoginRequest{Username: "berta@example.org", Password: *created.TemporaryPassword}, nil)

	for _, tt := range []struct {
		client *client
		status int
		code   string
	}{
		{e.client(), http.StatusUnauthorized, "unauthenticated"},
		{temporary, http.StatusForbidden, "password_change_required"},
	} {
		tt.client.expectError(tt.status, tt.code, "GET", picturePath, nil)
		tt.client.expectError(tt.status, tt.code, "DELETE", picturePath, nil)
		tt.client.expectError(tt.status, tt.code, "PUT", "/api/auth/display-name", api.ChangeDisplayNameRequest{Version: 1, DisplayName: "Neu"})
		if status, e := tt.client.sendPicture(pngPicture); status != tt.status || e.Code != tt.code {
			t.Errorf("save picture: got %d %q, want %d %q", status, e.Code, tt.status, tt.code)
		}
	}
}

func TestOwnDisplayNameIsChanged(t *testing.T) {
	const path = "/api/auth/display-name"
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, user := signIn(admin, "berta", api.Contributor)
	version := getMe(berta).Version

	berta.expectError(http.StatusBadRequest, "invalid", "PUT", path, api.ChangeDisplayNameRequest{Version: version, DisplayName: "  "})
	berta.mustDo(http.StatusNoContent, "PUT", path, api.ChangeDisplayNameRequest{Version: version, DisplayName: " Berta Beispiel "}, nil)
	if me := getMe(berta); me.DisplayName != "Berta Beispiel" || me.Version != version+1 {
		t.Errorf("unexpected account: %+v", me)
	}

	berta.mustDo(http.StatusNoContent, "PUT", path, api.ChangeDisplayNameRequest{Version: version, DisplayName: "Berta Beispiel"}, nil)
	berta.expectError(http.StatusConflict, "outdated", "PUT", path, api.ChangeDisplayNameRequest{Version: version, DisplayName: "Berta B."})
	if n := auditCount(e, "user.name_changed"); n != 1 {
		t.Errorf("recorded %d changes, want 1", n)
	}

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/api/platform/audit", nil, &page)
	raw, err := json.Marshal([]any{page.Entries[0].Summary, page.Entries[0].Details})
	if err != nil {
		t.Fatal(err)
	}
	if page.Entries[0].Action != "user.name_changed" || bytes.Contains(raw, []byte("Berta")) {
		t.Errorf("unexpected platform event: %s %s", page.Entries[0].Action, raw)
	}

	// An edit an admin started before the change must not silently bring back the old name.
	admin.expectError(http.StatusConflict, "outdated", "PUT", "/t/users/"+audit.ID(user.Id), withDepartments(user, user.Departments...))
}

func TestRenamingByAnAdminMakesTheOwnEditOutdated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	berta, user := signIn(admin, "berta", api.Contributor)
	version := getMe(berta).Version

	user.DisplayName = "Berta vom Admin"
	admin.mustDo(http.StatusOK, "PUT", "/t/users/"+audit.ID(user.Id), withDepartments(user, user.Departments...), nil)
	berta.expectError(http.StatusConflict, "outdated", "PUT", "/api/auth/display-name", api.ChangeDisplayNameRequest{Version: version, DisplayName: "Berta selbst"})
}
