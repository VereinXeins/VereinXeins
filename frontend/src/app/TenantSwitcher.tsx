import UnfoldMoreIcon from "@mui/icons-material/UnfoldMore";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";

import type { Tenant } from "../api/gen";
import { membershipLabel } from "../shared/format";
import { TenantIcon } from "../shared/TenantIcon";
import { dashboardPage, tenantPages } from "./tenantPages";

type Props = { current: Tenant; tenants: Tenant[]; onNavigate: () => void };

export function TenantSwitcher({ current, tenants, onNavigate }: Props) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  const open = (tenant: Tenant) => {
    setAnchor(null);
    onNavigate();
    const pages = tenantPages(tenant);
    const page = pages.find((p) => `${pathname}/`.startsWith(`/vereine/${current.id}/${p.path}/`)) ?? dashboardPage;
    void navigate({ to: `/vereine/${tenant.id}/${page.path}` });
  };

  return (
    <>
      <ButtonBase
        aria-label={`Verein wechseln, aktuell ${current.name}`}
        aria-haspopup="menu"
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{
          width: "100%",
          gap: 1.5,
          p: 1,
          mt: 2,
          mb: 0.5,
          borderRadius: "14px",
          textAlign: "left",
          border: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          "&:hover": { bgcolor: "action.hover" },
        }}
      >
        <TenantIcon kind={current.kind} size={36} />
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
            {current.name}
          </Typography>
          <Typography variant="caption" color="textSecondary" noWrap component="div">
            {membershipLabel(current)}
          </Typography>
        </Box>
        <UnfoldMoreIcon fontSize="small" sx={{ color: "text.secondary" }} />
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: anchor?.clientWidth, maxHeight: 400, mt: 0.5 } } }}
      >
        {tenants.map((t) => (
          <MenuItem key={t.id} selected={t.id === current.id} onClick={() => open(t)} sx={{ gap: 1.5 }}>
            <TenantIcon kind={t.kind} size={32} />
            <ListItemText primary={t.name} secondary={membershipLabel(t)} slotProps={{ primary: { noWrap: true } }} />
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
