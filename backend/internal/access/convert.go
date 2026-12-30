package access

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"

func MembershipToAPI(m Membership) api.Tenant {
	modules := make([]api.ModuleKey, 0, len(m.Modules))
	for _, key := range m.Modules {
		modules = append(modules, api.ModuleKey(key))
	}
	t := api.Tenant{Id: m.TenantID, Name: m.Name, Kind: api.TenantKind(m.Kind), Role: RoleToAPI(m.Admin), Admin: m.Admin, Departments: DepartmentsToAPI(m.Departments), Grants: grantsToAPI(m.Grants), Modules: modules}
	if m.Admin {
		setup := SetupToAPI(m.Setup)
		t.Setup = &setup
	}
	return t
}

// RoleToAPI keeps the field the interface of the previous release reads.
func RoleToAPI(admin bool) api.Role {
	if admin {
		return api.Admin
	}
	return api.Contributor
}

func SetupToAPI(s Setup) api.TenantSetup {
	steps := make([]api.SetupStep, 0, len(s.SkippedSteps))
	for _, step := range s.SkippedSteps {
		steps = append(steps, api.SetupStep(step))
	}
	return api.TenantSetup{Version: s.Version, SkippedSteps: steps, Finished: s.Finished}
}

func DepartmentsToAPI(in []Department) []api.Department {
	out := make([]api.Department, 0, len(in))
	for _, d := range in {
		out = append(out, api.Department(d))
	}
	return out
}

func grantsToAPI(grants []Grant) []api.Grant {
	out := make([]api.Grant, 0, len(grants))
	for _, g := range grants {
		out = append(out, api.Grant{Department: api.Department(g.Department), Permissions: g.Permissions})
	}
	return out
}
