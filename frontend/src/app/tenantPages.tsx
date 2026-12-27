import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import HistoryIcon from "@mui/icons-material/History";
import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import type { ReactNode } from "react";

import type { Tenant } from "../api/gen";
import { canSeeMembers } from "../features/members/access";

type TenantPage = { path: string; label: string; icon: ReactNode };

const areas: TenantPage = { path: "bereiche", label: "Bereiche & Ämter", icon: <AccountTreeOutlinedIcon /> };
const members: TenantPage = { path: "mitglieder", label: "Mitglieder", icon: <GroupsOutlinedIcon /> };
const adminPages: TenantPage[] = [
  { path: "konten", label: "Konten", icon: <PeopleOutlinedIcon /> },
  { path: "protokoll", label: "Protokoll", icon: <HistoryIcon /> },
];

export function tenantPages(tenant: Tenant): [TenantPage, ...TenantPage[]] {
  return [areas, ...(canSeeMembers(tenant) ? [members] : []), ...(tenant.role === "admin" ? adminPages : [])];
}
