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

func createMember(c *client, first string, groups ...api.TargetGroup) api.Member {
	c.env.t.Helper()
	var m api.Member
	c.mustDo(http.StatusCreated, "POST", "/t/members", api.CreateMemberRequest{
		FirstName: first, LastName: "Fantasie", TargetGroups: append([]api.TargetGroup{}, groups...),
	}, &m)
	return m
}

func updateOf(m api.Member) api.UpdateMemberRequest {
	return api.UpdateMemberRequest{
		Version: m.Version, FirstName: m.FirstName, LastName: m.LastName, Email: m.Email, Phone: m.Phone,
		GuardianName: m.GuardianName, TargetGroups: m.TargetGroups, Active: m.Active,
		EmailAllowed: m.EmailAllowed, PreferredChannel: m.PreferredChannel,
	}
}

func listMembers(c *client) []api.Member {
	c.env.t.Helper()
	var list []api.Member
	c.mustDo(http.StatusOK, "GET", "/t/members", nil, &list)
	return list
}

// signInWith creates an account with departments and signs it in.
func signInWith(admin *client, username string, departments ...api.Department) *client {
	admin.env.t.Helper()
	c, user := signIn(admin, username, notAdmin)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/t/users/%d", user.Id), withDepartments(user, departments...), nil)
	return c
}

func TestMembersAreManagedByAdminsAndTheirDepartment(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	member := createMember(admin, "Mia", "passive", "hobby_player", "passive")
	if want := []api.TargetGroup{"hobby_player", "passive"}; !slices.Equal(member.TargetGroups, want) || !member.Active {
		t.Fatalf("unexpected member: %+v", member)
	}
	path := "/t/members/" + member.Id.String()
	input := api.CreateMemberRequest{FirstName: "Max", LastName: "Fantasie", TargetGroups: []api.TargetGroup{}}

	management := signInWith(admin, "vera", "membership")
	createMember(management, "Moritz", "active_adult")
	changed := updateOf(member)
	changed.Active = false
	management.mustDo(http.StatusOK, "PUT", path, changed, &member)
	if member.Active || member.Version != 2 {
		t.Fatalf("member not deactivated: %+v", member)
	}

	sports := signInWith(admin, "sven", "sports")
	if n := len(listMembers(sports)); n != 2 {
		t.Fatalf("%d members, want 2", n)
	}
	sports.expectError(http.StatusForbidden, "forbidden", "POST", "/t/members", input)
	sports.expectError(http.StatusForbidden, "forbidden", "PUT", path, updateOf(member))

	contributor, _ := signIn(admin, "zoe", notAdmin)
	contributor.expectError(http.StatusForbidden, "forbidden", "GET", "/t/members", nil)
	contributor.expectError(http.StatusForbidden, "forbidden", "POST", "/t/members", input)
}

func TestMembersOfOtherTenantsAreHidden(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	member := createMember(admin, "Mia")
	outsider, user := signIn(admin, "olaf", notAdmin)
	first := e.tenant
	e.tenant = addTenant(e, "Anderer Verein", user.Id, isAdmin)
	addMember(e, e.tenant, adminID(admin), isAdmin)

	if n := len(listMembers(outsider)); n != 0 {
		t.Errorf("%d members of another tenant are visible", n)
	}
	admin.expectError(http.StatusNotFound, "not_found", "PUT", "/t/members/"+member.Id.String(), updateOf(member))
	// Olaf is an admin only in the second tenant.
	outsider.expectError(http.StatusForbidden, "forbidden", "GET", tenantPath(first, "members"), nil)
}

func TestMemberInputIsValidated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	str := func(s string) *string { return &s }
	valid := api.CreateMemberRequest{
		FirstName: " Jan ", LastName: "Fantasie", GuardianName: str("Petra Fantasie"), Email: str("petra@example.org"),
		TargetGroups: []api.TargetGroup{"active_youth"},
	}
	for name, change := range map[string]func(*api.CreateMemberRequest){
		"blank name":              func(r *api.CreateMemberRequest) { r.FirstName = "  " },
		"youth without guardian":  func(r *api.CreateMemberRequest) { r.GuardianName = nil },
		"blank guardian of youth": func(r *api.CreateMemberRequest) { r.GuardianName = str(" ") },
		"child without guardian": func(r *api.CreateMemberRequest) {
			r.TargetGroups, r.GuardianName = []api.TargetGroup{"active_child"}, nil
		},
		"unknown target group":  func(r *api.CreateMemberRequest) { r.TargetGroups = []api.TargetGroup{"parents"} },
		"broken e-mail address": func(r *api.CreateMemberRequest) { r.Email = str("petra") },
	} {
		t.Run(name, func(t *testing.T) {
			req := valid
			change(&req)
			admin.expectError(http.StatusBadRequest, "invalid", "POST", "/t/members", req)
		})
	}
	var m api.Member
	admin.mustDo(http.StatusCreated, "POST", "/t/members", valid, &m)
	if m.FirstName != "Jan" || m.GuardianName == nil || *m.GuardianName != "Petra Fantasie" || m.Phone != nil {
		t.Errorf("unexpected member: %+v", m)
	}
	child := valid
	child.FirstName, child.TargetGroups = "Kim", []api.TargetGroup{"passive", "active_child"}
	admin.mustDo(http.StatusCreated, "POST", "/t/members", child, &m)
	if !slices.Equal(m.TargetGroups, []api.TargetGroup{"active_child", "passive"}) {
		t.Errorf("target groups of the child: %v", m.TargetGroups)
	}
}

func TestMemberContactSettings(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	m := createMember(admin, "Mia")
	path := "/t/members/" + m.Id.String()
	if !m.EmailAllowed || m.PreferredChannel != nil {
		t.Fatalf("mails must be allowed by default and no wish assumed: %+v", m)
	}
	prefer := func(c api.MemberChannel) *api.MemberChannel { return &c }
	address, no := "mia@example.org", false

	in := updateOf(m)
	in.PreferredChannel = prefer("email")
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, in)
	in.Email = &address
	in.EmailAllowed = false
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, in)
	in.PreferredChannel = prefer("website")
	admin.expectError(http.StatusBadRequest, "invalid", "PUT", path, in)
	in.PreferredChannel = prefer("whatsapp")
	admin.mustDo(http.StatusOK, "PUT", path, in, &m)
	if m.EmailAllowed || m.PreferredChannel == nil || *m.PreferredChannel != "whatsapp" || m.Version != 2 {
		t.Errorf("settings were not saved: %+v", m)
	}
	admin.mustDo(http.StatusOK, "PUT", path, updateOf(m), &m)
	if m.Version != 2 {
		t.Error("unchanged settings count as a change")
	}
	in = updateOf(m)
	in.EmailAllowed, in.PreferredChannel = true, nil
	var reset api.Member
	admin.mustDo(http.StatusOK, "PUT", path, in, &reset)
	if !reset.EmailAllowed || reset.PreferredChannel != nil {
		t.Errorf("settings were not reset: %+v", reset)
	}

	admin.mustDo(http.StatusCreated, "POST", "/t/members", api.CreateMemberRequest{
		FirstName: "Jan", LastName: "Fantasie", Email: &address, TargetGroups: []api.TargetGroup{}, EmailAllowed: &no, PreferredChannel: prefer("in_person"),
	}, &m)
	if m.EmailAllowed || *m.PreferredChannel != "in_person" {
		t.Errorf("settings of a new member were ignored: %+v", m)
	}
}

func TestMemberChangesAreRecordedWithoutPersonalData(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	member := createMember(admin, "Mia")
	path := "/t/members/" + member.Id.String()

	admin.mustDo(http.StatusOK, "PUT", path, updateOf(member), nil)
	if n := auditCount(e, "member.updated"); n != 0 {
		t.Fatalf("saving without a change was recorded %d times", n)
	}
	mail := "geheim@example.org"
	changed := updateOf(member)
	changed.Email, changed.LastName = &mail, "Neuname"
	admin.mustDo(http.StatusOK, "PUT", path, changed, nil)
	changed.LastName = "Drittname"
	admin.expectError(http.StatusConflict, "outdated", "PUT", path, changed)

	var stored string
	if err := e.owner.QueryRow(context.Background(),
		"SELECT string_agg(summary || details::text, ' ') FROM audit_log WHERE entity_type = 'member'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	for _, personal := range []string{"Mia", "Fantasie", "Neuname", "geheim"} {
		if strings.Contains(stored, personal) {
			t.Errorf("audit log contains %q: %s", personal, stored)
		}
	}
	if !strings.Contains(stored, `["lastName", "email"]`) {
		t.Errorf("changed fields are missing: %s", stored)
	}

	var page api.AuditPage
	admin.mustDo(http.StatusOK, "GET", "/t/audit?limit=1", nil, &page)
	if name := page.Entries[0].SubjectName; name == nil || *name != "Mia Neuname" {
		t.Errorf("subject = %v, want the current name", name)
	}
}
