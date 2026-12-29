import type { Tenant } from "../api/gen";

export const can = ({ grants }: Tenant, ...permissions: string[]) => grants.some((g) => permissions.some((p) => g.permissions.includes(p)));

export const canIn = ({ grants }: Tenant, department: string, permission: string) =>
  grants.some((g) => g.department === department && g.permissions.includes(permission));

export const departmentsWith = ({ grants }: Tenant, permission: string) => grants.filter((g) => g.permissions.includes(permission)).map((g) => g.department);
