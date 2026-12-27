import type { Survey, Tenant } from "../../api/gen";

export const canSeeSurveys = ({ modules }: Tenant) => modules.includes("surveys");

export const canCreateSurveys = ({ departments }: Tenant) => departments.length > 0;

export const canStartSurvey = ({ departments }: Tenant, { department }: Survey) => departments.includes(department);
