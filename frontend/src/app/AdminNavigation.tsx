import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import DomainOutlinedIcon from "@mui/icons-material/DomainOutlined";
import ExtensionOutlinedIcon from "@mui/icons-material/ExtensionOutlined";
import HistoryIcon from "@mui/icons-material/History";
import MonitorHeartOutlinedIcon from "@mui/icons-material/MonitorHeartOutlined";
import Box from "@mui/material/Box";
import List from "@mui/material/List";
import Typography from "@mui/material/Typography";
import { useRouterState } from "@tanstack/react-router";

import { TopItem } from "./Navigation";

const pages = [
  { to: "/betrieb/vereine", label: "Vereine", icon: <DomainOutlinedIcon /> },
  { to: "/betrieb/app-funktionen", label: "App-Funktionen", icon: <ExtensionOutlinedIcon /> },
  { to: "/betrieb/protokoll", label: "Betriebsprotokoll", icon: <HistoryIcon /> },
  { to: "/betrieb/status", label: "Systemstatus", icon: <MonitorHeartOutlinedIcon /> },
];

export function AdminNavigation({ onNavigate }: { onNavigate: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <Box component="nav" aria-label="Admin-Bereich">
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, p: 1.5, mb: 2, borderRadius: "14px", border: 1, borderColor: "secondary.main", bgcolor: "highlight" }}>
        <AdminPanelSettingsOutlinedIcon sx={{ color: "secondary.main" }} />
        <div>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            Admin-Bereich
          </Typography>
          <Typography variant="caption" color="textSecondary" component="div">
            Für alle Vereine
          </Typography>
        </div>
      </Box>
      <List dense sx={{ display: "grid", gap: 0.5 }}>
        {pages.map((page) => (
          <TopItem key={page.to} {...page} selected={pathname === page.to} onNavigate={onNavigate} />
        ))}
      </List>
    </Box>
  );
}
