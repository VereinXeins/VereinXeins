package access

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"

func MembershipToAPI(m Membership) api.Tenant {
	appFunctions := make([]api.AppFunctionKey, 0, len(m.AppFunctions))
	for _, key := range m.AppFunctions {
		appFunctions = append(appFunctions, api.AppFunctionKey(key))
	}
	t := api.Tenant{Id: m.TenantID, Name: m.Name, Kind: api.TenantKind(m.Kind), Admin: m.Admin, Departments: DepartmentsToAPI(m.Departments), Grants: grantsToAPI(m.Grants), AppFunctions: appFunctions, Modules: &appFunctions}
	if m.Admin {
		setup := SetupToAPI(m.Setup)
		t.Setup = &setup
	}
	return t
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
