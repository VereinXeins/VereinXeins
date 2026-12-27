import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import type { ReactNode } from "react";

import type { Tenant } from "../api/gen";
import { canSeeMembers } from "../features/members/access";
import { canCreateSurveys, canSeeSurveys } from "../modules/surveys/access";

type TenantPage = { path: string; label: string };
type TenantCategory = { label: string; icon: ReactNode; pages: TenantPage[] };

export const dashboardPage: TenantPage = { path: "uebersicht", label: "Übersicht" };

export function tenantCategories(tenant: Tenant): TenantCategory[] {
  const categories: TenantCategory[] = [
    {
      label: "Mitglieder & Ämter",
      icon: <GroupsOutlinedIcon />,
      pages: [...(canSeeMembers(tenant) ? [{ path: "mitglieder", label: "Mitglieder" }] : []), { path: "bereiche", label: "Bereiche & Ämter" }],
    },
  ];
  if (canSeeSurveys(tenant)) {
    categories.push({
      label: "Umfragen",
      icon: <PollOutlinedIcon />,
      pages: [{ path: "umfragen", label: "Alle Umfragen" }, ...(canCreateSurveys(tenant) ? [{ path: "umfragen/neu", label: "Umfrage anlegen" }] : [])],
    });
  }
  if (tenant.role === "admin") {
    categories.push({
      label: "Verwaltung",
      icon: <AdminPanelSettingsOutlinedIcon />,
      pages: [
        { path: "konten", label: "Konten" },
        { path: "module", label: "Module" },
        { path: "protokoll", label: "Protokoll" },
      ],
    });
  }
  return categories;
}

export const tenantPages = (tenant: Tenant): TenantPage[] => [dashboardPage, ...tenantCategories(tenant).flatMap((c) => c.pages)];
