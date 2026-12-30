import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import CampaignOutlinedIcon from "@mui/icons-material/CampaignOutlined";
import ChecklistOutlinedIcon from "@mui/icons-material/ChecklistOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import HistoryIcon from "@mui/icons-material/History";
import ManageAccountsOutlinedIcon from "@mui/icons-material/ManageAccountsOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import type { ReactNode } from "react";

import type { Tenant } from "../api/gen";
import { canSeeChannelsPage } from "../features/channels/access";
import { channelsPath } from "../features/channels/channels";
import { canSeeMembers } from "../features/members/access";
import { isSetupOpen, setupPath } from "../features/setup/access";
import { canCreateSurveys, canSeeSurveys } from "../appfunctions/surveys/access";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { canSeeProcesses } from "../processes/access";
import { can } from "../shared/permissions";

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
  if (canSeeProcesses(tenant)) {
    categories.unshift({ label: "Prozesse", icon: <AccountTreeOutlinedIcon />, pages: [{ path: "prozesse", label: "Alle Durchgänge" }] });
  }
  if (canSeeTasks(tenant)) {
    categories.unshift({
      label: "Aufgaben",
      icon: <TaskAltOutlinedIcon />,
      pages: [
        { path: "aufgaben", label: "Meine Aufgaben" },
        { path: "aufgaben/alle", label: "Alle Aufgaben" },
      ],
    });
  }
  if (canSeeSurveys(tenant)) {
    categories.push({
      label: "Umfragen",
      icon: <PollOutlinedIcon />,
      pages: [{ path: "umfragen", label: "Alle Umfragen" }, ...(canCreateSurveys(tenant) ? [{ path: "umfragen/neu", label: "Umfrage anlegen" }] : [])],
    });
  }
  return categories;
}

export function tenantAdminPages(tenant: Tenant): (TenantPage & { icon: ReactNode })[] {
  const isAdmin = tenant.admin;
  return [
    ...(isAdmin && isSetupOpen(tenant) ? [{ path: setupPath, label: "Ersteinrichtung", icon: <ChecklistOutlinedIcon /> }] : []),
    ...(isAdmin
      ? [
          { path: "konten", label: "Konten", icon: <ManageAccountsOutlinedIcon /> },
          { path: "ressorts", label: "Ressorts & Rechte", icon: <BusinessCenterOutlinedIcon /> },
        ]
      : []),
    ...(canSeeChannelsPage(tenant) ? [{ path: channelsPath, label: "Kanäle", icon: <CampaignOutlinedIcon /> }] : []),
    ...(can(tenant, "audit.read") ? [{ path: "protokoll", label: "Protokoll", icon: <HistoryIcon /> }] : []),
  ];
}

export const tenantPages = (tenant: Tenant): TenantPage[] => [dashboardPage, ...tenantCategories(tenant).flatMap((c) => c.pages), ...tenantAdminPages(tenant)];
