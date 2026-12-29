import type { Tenant } from "../../api/gen";
import { can } from "../../shared/permissions";

export const canSeeMembers = (tenant: Tenant) => can(tenant, "members.read", "members.manage");

export const canEditMembers = (tenant: Tenant) => can(tenant, "members.manage");
