import type { Task, Tenant } from "../../api/gen";
import { can } from "../../shared/permissions";

export const canSeeTasks = (tenant: Tenant) => tenant.appFunctions.includes("tasks") && can(tenant, "tasks.read", "tasks.manage");

export const canCreateTasks = (tenant: Tenant) => can(tenant, "tasks.create", "tasks.manage");

export const canManageTasks = (tenant: Tenant) => can(tenant, "tasks.manage");

export const canManageLabels = (tenant: Tenant) => can(tenant, "tasks.labels");

export const isUnassigned = ({ responsible, deputy }: Task) => !responsible?.hasAccess && !deputy?.hasAccess;

// Tasks in deactivated areas rest, so they are nobody's current work.
export const isMine = ({ area, responsible, deputy }: Task, userId: number) => area.active && (responsible?.id === userId || deputy?.id === userId);
