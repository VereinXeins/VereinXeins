import type { Tenant } from "../api/gen";

export const canSeeProcesses = ({ modules }: Tenant) => modules.includes("processes");

export const runsPath = (tenantId: string) => `/vereine/${tenantId}/ablaeufe`;

export type RunFilters = { beendet?: true };

export const parseRunFilters = (search: Record<string, unknown>): RunFilters => (search.beendet === true ? { beendet: true } : {});
