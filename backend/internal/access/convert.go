package access

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"

func MembershipToAPI(m Membership) api.Tenant {
	return api.Tenant{Id: m.TenantID, Name: m.Name, Kind: api.TenantKind(m.Kind), Role: api.Role(m.Role)}
}
