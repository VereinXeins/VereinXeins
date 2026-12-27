import type { MyTask, Task, Tenant } from "../../api/gen";

export const canSeeTasks = ({ modules }: Tenant) => modules.includes("tasks");

// Tasks in deactivated areas rest, so they are nobody's current work.
export const isMine = ({ area, responsible, deputy }: Task, userId: number) => area.active && (responsible?.id === userId || deputy?.id === userId);

export const taskPath = ({ id, tenant }: Pick<MyTask, "id" | "tenant">) => `/vereine/${tenant.id}/aufgaben/${id}`;
