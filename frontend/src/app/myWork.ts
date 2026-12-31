import type { Tenant } from "../api/gen";
import { parseTaskFilters, type TaskFilters } from "../appfunctions/tasks/filters";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { canSeeProcesses } from "../processes/access";

export const seesOwnWork = (tenants: Tenant[]) => tenants.some((t) => canSeeTasks(t) || canSeeProcesses(t));

export type MyWorkFilters = Pick<TaskFilters, "label" | "frist" | "spalte"> & { verein?: string };

export function parseMyWorkFilters(search: Record<string, unknown>): MyWorkFilters {
  const { label, frist, spalte } = parseTaskFilters(search);
  return { verein: typeof search.verein === "string" ? search.verein : undefined, label, frist, spalte };
}
