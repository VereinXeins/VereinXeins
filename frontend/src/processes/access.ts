import type { MyProcessStep, Tenant } from "../api/gen";

export const canSeeProcesses = ({ appFunctions }: Tenant) => appFunctions.includes("processes");

export const runsPath = (tenantId: string) => `/vereine/${tenantId}/prozesse`;

export const runPath = ({ tenant, runId }: Pick<MyProcessStep, "tenant" | "runId">) => `${runsPath(tenant.id)}/${runId}`;

export type RunFilters = { beendet?: true };

export const parseRunFilters = (search: Record<string, unknown>): RunFilters => (search.beendet === true ? { beendet: true } : {});
