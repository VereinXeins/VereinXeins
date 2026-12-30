import type { Survey, Tenant } from "../../api/gen";
import { can, canIn } from "../../shared/permissions";

export const canSeeSurveys = ({ appFunctions }: Tenant) => appFunctions.includes("surveys");

export const canCreateSurveys = (tenant: Tenant) => can(tenant, "surveys.create");

export const canStartSurvey = (tenant: Tenant, { department }: Survey) => canIn(tenant, department, "surveys.create");
