package app_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

const importPath = "/t/members/import"

func importRow(line int, first, last, email string, groups ...string) api.MemberImportRow {
	return api.MemberImportRow{Line: line, FirstName: first, LastName: last, Email: email, TargetGroups: append([]string{}, groups...)}
}

func importRows(c *client, dryRun bool, rows ...api.MemberImportRow) []api.MemberImportResult {
	c.env.t.Helper()
	var out []api.MemberImportResult
	c.mustDo(http.StatusOK, "POST", importPath, api.ImportMembersRequest{DryRun: dryRun, Rows: rows}, &out)
	return out
}

func statuses(results []api.MemberImportResult) []api.MemberImportStatus {
	out := make([]api.MemberImportStatus, 0, len(results))
	for _, r := range results {
		out = append(out, r.Status)
	}
	return out
}

func TestImportAddsOnlyNewValidMembers(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	importRows(admin, false, importRow(2, "Mia", "von Berg", "mia@example.org"))
	inactive := listMembers(admin)[0]
	change := updateOf(inactive)
	change.Active = false
	admin.mustDo(http.StatusOK, "PUT", "/t/members/"+inactive.Id.String(), change, nil)

	youth := importRow(6, "Jan", "Fantasie", "petra@example.org", "active_youth")
	youthWithParent := youth
	youthWithParent.Line, youthWithParent.GuardianName = 7, " Petra Fantasie "
	rows := []api.MemberImportRow{
		importRow(2, " MIA ", "von  berg", "Mia@Example.org "),
		importRow(3, "Mia", "von Berg", "andere@example.org", "passive", "hobby_player"),
		importRow(4, "mia", "VON BERG", "ANDERE@example.org"),
		importRow(5, "", strings.Repeat("x", 121), "kaputt", "Trainer"),
		youth,
		youthWithParent,
		importRow(8, "Ohne", "Mail", ""),
		importRow(9, "ohne", "mail", ""),
	}
	want := []api.MemberImportStatus{"existing", "new", "existing", "invalid", "invalid", "new", "new", "existing"}

	preview := importRows(admin, true, rows...)
	if !slices.Equal(statuses(preview), want) {
		t.Fatalf("preview = %v, want %v", statuses(preview), want)
	}
	if n := len(listMembers(admin)); n != 1 {
		t.Fatalf("a dry run saved members: %d", n)
	}
	if n := auditCount(e, "member.created"); n != 1 {
		t.Fatalf("a dry run was recorded: %d entries", n)
	}
	for i, reason := range map[int]string{
		0: "Gibt es schon als inaktives Mitglied.",
		2: "Steht schon in Zeile 3 der Datei.",
		3: "E-Mail-Adresse ist ungültig. Vorname fehlt. Nachname ist zu lang (höchstens 120 Zeichen). Die Zielgruppe „Trainer“ ist unbekannt.",
		4: "Bitte bei aktiven Jugendlichen ein Elternteil angeben. E-Mail und Telefon gehören dann dieser Person.",
		7: "Steht schon in Zeile 8 der Datei.",
	} {
		if got := preview[i].Reason; got == nil || *got != reason {
			t.Errorf("reason of line %d = %v, want %q", preview[i].Line, got, reason)
		}
	}

	if got := statuses(importRows(admin, false, rows...)); !slices.Equal(got, want) {
		t.Fatalf("import = %v, want %v", got, want)
	}
	list := listMembers(admin)
	if len(list) != 4 {
		t.Fatalf("%d members, want 4", len(list))
	}
	for _, m := range list {
		if m.Id == inactive.Id && (m.Active || m.Version != 2) {
			t.Errorf("the import changed an existing member: %+v", m)
		}
		if m.FirstName == "Jan" && (m.GuardianName == nil || *m.GuardianName != "Petra Fantasie" || m.Phone != nil) {
			t.Errorf("unexpected member: %+v", m)
		}
	}
	if n := auditCount(e, "member.created"); n != 4 {
		t.Errorf("%d audit entries, want one for each member", n)
	}
	var stored string
	if err := e.owner.QueryRow(context.Background(),
		"SELECT string_agg(summary || details::text, ' ') FROM audit_log WHERE entity_type = 'member'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	for _, personal := range []string{"Mia", "Jan", "Fantasie", "Petra", "example.org"} {
		if strings.Contains(stored, personal) {
			t.Errorf("audit log contains %q: %s", personal, stored)
		}
	}

	if got := statuses(importRows(admin, false, rows...)); slices.Contains(got, "new") {
		t.Errorf("a repeated import added members again: %v", got)
	}
}

func TestImportComparesNamesAsTheyAreDisplayed(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	createMember(admin, "Jo\u0308rg")
	if got := statuses(importRows(admin, true, importRow(2, "J\u00f6rg", "Fantasie", ""))); !slices.Equal(got, []api.MemberImportStatus{"existing"}) {
		t.Errorf("composed and decomposed umlauts differ: %v", got)
	}
}

func TestImportNeedsTheRightToAddMembers(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	row := importRow(2, "Mia", "Fantasie", "")
	for _, dryRun := range []bool{true, false} {
		body := api.ImportMembersRequest{DryRun: dryRun, Rows: []api.MemberImportRow{row}}
		signInWith(admin, fmt.Sprintf("sven%t", dryRun), "sports").expectError(http.StatusForbidden, "forbidden", "POST", importPath, body)
		contributor, _ := signIn(admin, fmt.Sprintf("zoe%t", dryRun), api.Contributor)
		contributor.expectError(http.StatusForbidden, "forbidden", "POST", importPath, body)
		e.client().expectError(http.StatusUnauthorized, "unauthenticated", "POST", importPath, body)
	}
	if n := len(listMembers(admin)); n != 0 {
		t.Fatalf("%d members, want none", n)
	}
	if got := statuses(importRows(signInWith(admin, "vera", "membership"), false, row)); !slices.Equal(got, []api.MemberImportStatus{"new"}) {
		t.Errorf("import by the department membership = %v", got)
	}
}

func TestImportStaysInItsTenant(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	row := importRow(2, "Mia", "Fantasie", "mia@example.org")
	importRows(admin, false, row)
	outsider, user := signIn(admin, "olaf", api.Contributor)
	first := e.tenant
	e.tenant = addTenant(e, "Anderer Verein", user.Id, api.Admin)

	outsider.expectError(http.StatusForbidden, "forbidden", "POST", tenantPath(first, "members/import"),
		api.ImportMembersRequest{Rows: []api.MemberImportRow{row}})
	// The same person in another club must neither count as existing nor be revealed.
	if got := statuses(importRows(outsider, true, row)); !slices.Equal(got, []api.MemberImportStatus{"new"}) {
		t.Errorf("import in another tenant = %v", got)
	}
}

func TestImportIsLimited(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	rows := make([]api.MemberImportRow, 0, 2001)
	for i := range cap(rows) {
		row := importRow(i+2, fmt.Sprintf("Maximiliane-Katharina %d", i), "Fantasie-Musterhausen", fmt.Sprintf("maximiliane.fantasie.%d@example.org", i), "active_youth", "hobby_player")
		row.GuardianName, row.Phone = "Alexandra Fantasie-Musterhausen", "+49 171 12345678"
		rows = append(rows, row)
	}
	admin.expectError(http.StatusBadRequest, "invalid", "POST", importPath, api.ImportMembersRequest{Rows: rows})
	admin.expectError(http.StatusBadRequest, "invalid", "POST", importPath, api.ImportMembersRequest{Rows: []api.MemberImportRow{}})
	if n := len(listMembers(admin)); n != 0 {
		t.Fatalf("%d members, want none", n)
	}
	importRows(admin, false, rows[:2000]...)
	if n := len(listMembers(admin)); n != 2000 {
		t.Errorf("%d members, want 2000", n)
	}
}
