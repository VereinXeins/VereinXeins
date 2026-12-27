package access

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"

func MembershipToAPI(m Membership) api.Tenant {
	modules := make([]api.ModuleKey, 0, len(m.Modules))
	for _, key := range m.Modules {
		modules = append(modules, api.ModuleKey(key))
	}
	return api.Tenant{Id: m.TenantID, Name: m.Name, Kind: api.TenantKind(m.Kind), Role: api.Role(m.Role), Departments: DepartmentsToAPI(m.Departments), Modules: modules}
}

func DepartmentsToAPI(in []Department) []api.Department {
	out := make([]api.Department, 0, len(in))
	for _, d := range in {
		out = append(out, api.Department(d))
	}
	return out
}
