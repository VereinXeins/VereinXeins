import type { Tenant } from "../../api/gen";

export const canSeeSurveys = ({ modules }: Tenant) => modules.includes("surveys");

export const canCreateSurveys = ({ departments }: Tenant) => departments.length > 0;
