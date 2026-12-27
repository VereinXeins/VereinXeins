import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import ExtensionOutlinedIcon from "@mui/icons-material/ExtensionOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import HistoryIcon from "@mui/icons-material/History";
import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import SpaceDashboardOutlinedIcon from "@mui/icons-material/SpaceDashboardOutlined";
import type { ReactNode } from "react";

import type { Tenant } from "../api/gen";
import { canSeeMembers } from "../features/members/access";
import { canSeeSurveys } from "../modules/surveys/access";

type TenantPage = { path: string; label: string; icon: ReactNode };

const dashboard: TenantPage = { path: "uebersicht", label: "Übersicht", icon: <SpaceDashboardOutlinedIcon /> };
const areas: TenantPage = { path: "bereiche", label: "Bereiche & Ämter", icon: <AccountTreeOutlinedIcon /> };
const members: TenantPage = { path: "mitglieder", label: "Mitglieder", icon: <GroupsOutlinedIcon /> };
const surveys: TenantPage = { path: "umfragen", label: "Umfragen", icon: <PollOutlinedIcon /> };
const adminPages: TenantPage[] = [
  { path: "konten", label: "Konten", icon: <PeopleOutlinedIcon /> },
  { path: "module", label: "Module", icon: <ExtensionOutlinedIcon /> },
  { path: "protokoll", label: "Protokoll", icon: <HistoryIcon /> },
];

export function tenantPages(tenant: Tenant): [TenantPage, ...TenantPage[]] {
  return [
    dashboard,
    areas,
    ...(canSeeMembers(tenant) ? [members] : []),
    ...(canSeeSurveys(tenant) ? [surveys] : []),
    ...(tenant.role === "admin" ? adminPages : []),
  ];
}
