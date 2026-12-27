import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import HistoryIcon from "@mui/icons-material/History";
import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import type { ReactNode } from "react";

import type { Tenant } from "../api/gen";

type TenantPage = { path: string; label: string; icon: ReactNode };

const areas: TenantPage = { path: "bereiche", label: "Bereiche & Ämter", icon: <AccountTreeOutlinedIcon /> };
const adminPages: TenantPage[] = [
  { path: "konten", label: "Konten", icon: <PeopleOutlinedIcon /> },
  { path: "protokoll", label: "Protokoll", icon: <HistoryIcon /> },
];

export function tenantPages({ role }: Tenant): [TenantPage, ...TenantPage[]] {
  return role === "admin" ? [areas, ...adminPages] : [areas];
}
