package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func listChannels(c *client) map[api.Channel]api.TenantChannel {
	c.env.t.Helper()
	var list []api.TenantChannel
	c.mustDo(http.StatusOK, "GET", "/t/channels", nil, &list)
	out := map[api.Channel]api.TenantChannel{}
	for _, ch := range list {
		out[ch.Channel] = ch
	}
	if len(list) != 6 || len(out) != 6 {
		c.env.t.Fatalf("every channel must be listed once: %+v", list)
	}
	return out
}

func channelInput(version int64, used bool, note string) api.UpdateTenantChannelRequest {
	return api.UpdateTenantChannelRequest{Version: version, Used: used, Note: note}
}

func TestChannelsStartUnusedAndAreRemembered(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	for key, ch := range listChannels(admin) {
		if ch.Used || ch.Note != "" || ch.Version != 1 {
			t.Errorf("%s: a new club must start without channels: %+v", key, ch)
		}
	}

	var saved api.TenantChannel
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/whatsapp", channelInput(1, true, "  Gruppe Eltern "), &saved)
	want := api.TenantChannel{Channel: api.ChannelWhatsapp, Version: 2, Used: true, Note: "Gruppe Eltern"}
	if list := listChannels(admin); saved != want || list[api.ChannelWhatsapp] != want || list[api.ChannelSignal].Used {
		t.Errorf("channel was not saved: %+v, %+v", saved, list)
	}

	admin.mustDo(http.StatusOK, "PUT", "/t/channels/whatsapp", channelInput(1, true, "Gruppe Eltern"), &saved)
	if saved != want || auditCount(e, "channel.updated") != 1 {
		t.Errorf("unchanged input must not count as a change: %+v", saved)
	}
	admin.expectError(http.StatusConflict, "outdated", "PUT", "/t/channels/whatsapp", channelInput(1, false, ""))
	admin.expectError(http.StatusConflict, "outdated", "PUT", "/t/channels/signal", channelInput(2, true, ""))
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/whatsapp", channelInput(2, false, "Gruppe Eltern"), &saved)
	if saved.Used || saved.Version != 3 || saved.Note != "Gruppe Eltern" {
		t.Errorf("the note must survive switching off: %+v", saved)
	}
}

func TestChannelChangesAreRecordedWithoutTheNote(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/notice_board", channelInput(1, true, ""), nil)
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/notice_board", channelInput(2, true, "Schlüssel bei Mia"), nil)
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/notice_board", channelInput(3, false, ""), nil)

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit", nil, &page)
	for i, want := range []string{`Kanal "Aushang" ausgeschaltet`, `Hinweis zum Kanal "Aushang" geändert`, `Kanal "Aushang" eingeschaltet`} {
		if page.Entries[i].Summary != want {
			t.Errorf("entry %d: %q, want %q", i, page.Entries[i].Summary, want)
		}
	}
	var n int
	if err := e.owner.QueryRow(context.Background(), "SELECT count(*) FROM audit_log WHERE details::text LIKE '%Mia%'").Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Error("the note was written to the log")
	}
}

func TestChannelInputIsValidated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/channels/fax", channelInput(1, true, ""))
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", "/t/channels/email", channelInput(1, true, strings.Repeat("ä", 201)))
}

func TestChannelsAreChangedByAdminsOfTheTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	first := e.tenant
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/email", channelInput(1, true, ""), nil)

	berta, _ := signIn(admin, "berta", api.Contributor)
	if !listChannels(berta)[api.ChannelEmail].Used {
		t.Error("contributors must see which channels the club uses")
	}
	berta.expectError(http.StatusForbidden, "forbidden", "PUT", "/t/channels/email", channelInput(2, false, ""))
	e.client().expectError(http.StatusUnauthorized, "unauthenticated", "GET", "/t/channels", nil)

	carl, _ := signIn(admin, "carl", api.Admin)
	foreign := addTenant(e, "Fremd", adminID(admin), api.Admin)
	for _, tenant := range []uuid.UUID{foreign, uuid.New()} {
		carl.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(tenant, "channels"), nil)
		carl.expectError(http.StatusForbidden, "forbidden", "PUT", tenantPath(tenant, "channels/email"), channelInput(1, true, ""))
	}

	e.tenant = foreign
	if listChannels(admin)[api.ChannelEmail].Used {
		t.Error("a channel of another tenant is visible")
	}
	admin.mustDo(http.StatusOK, "PUT", "/t/channels/email", channelInput(1, true, "fremd"), nil)
	e.tenant = first
	if ch := listChannels(admin)[api.ChannelEmail]; ch.Note != "" || ch.Version != 2 {
		t.Errorf("a channel of another tenant was changed: %+v", ch)
	}
}
