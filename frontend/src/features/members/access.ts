import type { Tenant } from "../../api/gen";

export const canSeeMembers = ({ role, departments }: Tenant) => role === "admin" || departments.length > 0;

export const canEditMembers = ({ role, departments }: Tenant) => role === "admin" || departments.includes("membership");
