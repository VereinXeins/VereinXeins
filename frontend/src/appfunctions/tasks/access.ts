import type { MyTask, Task, Tenant } from "../../api/gen";
import { can } from "../../shared/permissions";

export const canSeeTasks = (tenant: Tenant) => tenant.appFunctions.includes("tasks") && can(tenant, "tasks.read", "tasks.manage");

export const canCreateTasks = (tenant: Tenant) => can(tenant, "tasks.create", "tasks.manage");

export const canManageLabels = (tenant: Tenant) => can(tenant, "tasks.labels");

export const isUnassigned = ({ responsible, deputy }: Task) => !responsible?.hasAccess && !deputy?.hasAccess;

export const taskPath = ({ id, tenant }: Pick<MyTask, "id" | "tenant">) => `/vereine/${tenant.id}/aufgaben/${id}`;

export const privateTaskPath = (id: string) => `/privat/${id}`;

export const myTaskPath = (task: MyTask) => (task.private ? privateTaskPath(task.id) : taskPath(task));
