import DomainOutlinedIcon from "@mui/icons-material/DomainOutlined";
import HistoryIcon from "@mui/icons-material/History";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import KeyOutlinedIcon from "@mui/icons-material/KeyOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";
import UnfoldMoreIcon from "@mui/icons-material/UnfoldMore";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Container from "@mui/material/Container";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import type { PaperProps } from "@mui/material/Paper";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import type { Tenant } from "../api/gen";
import { logoutMutation } from "../api/gen/@tanstack/react-query.gen";
import { useMe } from "../features/auth/session";
import { BrandMark } from "../shared/BrandMark";
import { ColorModeToggle } from "../shared/ColorModeToggle";
import { UserAvatar } from "../shared/UserAvatar";
import { useCurrentTenant } from "./currentTenant";
import { tenantPages } from "./tenantPages";
import { TenantSwitcher } from "./TenantSwitcher";

const drawerWidth = 264;

const sidebarSlotProps = { paper: { "data-color-scheme": "dark" } as PaperProps };

type NavItem = { to: string; label: string; icon: ReactNode };

const homeItems: NavItem[] = [{ to: "/", label: "Start", icon: <HomeOutlinedIcon /> }];

const platformItems: NavItem[] = [
  { to: "/betrieb/vereine", label: "Vereine", icon: <DomainOutlinedIcon /> },
  { to: "/betrieb/protokoll", label: "Betriebsprotokoll", icon: <HistoryIcon /> },
];

function tenantItems(tenant: Tenant): NavItem[] {
  return tenantPages(tenant).map(({ path, ...page }) => ({ ...page, to: `/vereine/${tenant.id}/${path}` }));
}

export function AppShell() {
  const me = useMe();
  const [mobileOpen, setMobileOpen] = useState(false);
  const hideNav = me.user.mustChangePassword;
  const tenant = useCurrentTenant();
  const closeMenu = () => setMobileOpen(false);

  const sidebar = (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", p: 2 }}>
      <Box sx={{ px: 1, py: 1.5, mb: 2 }}>
        <BrandMark />
      </Box>
      <NavList items={homeItems} onNavigate={closeMenu} />
      {tenant && me.tenants.length > 1 && <TenantSwitcher current={tenant} tenants={me.tenants} onNavigate={closeMenu} />}
      {tenant && <NavList title={me.tenants.length > 1 ? undefined : tenant.name} items={tenantItems(tenant)} onNavigate={closeMenu} />}
      {me.user.operator && <NavList title="Betrieb" items={platformItems} onNavigate={closeMenu} />}
      <Box sx={{ flexGrow: 1 }} />
      <Box sx={{ mb: 1.5 }}>
        <ColorModeToggle fullWidth />
      </Box>
      <UserMenu />
    </Box>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      <AppBar
        data-color-scheme="dark"
        position="fixed"
        color="default"
        elevation={0}
        sx={{
          display: { md: hideNav ? "flex" : "none" },
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Toolbar sx={{ gap: 1 }}>
          {!hideNav && (
            <IconButton color="inherit" edge="start" aria-label="Menü öffnen" onClick={() => setMobileOpen(true)}>
              <MenuIcon />
            </IconButton>
          )}
          <BrandMark />
          <Box sx={{ flexGrow: 1 }} />
          {hideNav && (
            <>
              <ColorModeToggle />
              <UserMenu compact />
            </>
          )}
        </Toolbar>
      </AppBar>

      {!hideNav && (
        <>
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            slotProps={sidebarSlotProps}
            sx={{ display: { xs: "block", md: "none" }, "& .MuiDrawer-paper": { width: drawerWidth } }}
          >
            {sidebar}
          </Drawer>
          <Drawer
            variant="permanent"
            slotProps={sidebarSlotProps}
            sx={{ display: { xs: "none", md: "block" }, width: drawerWidth, flexShrink: 0, "& .MuiDrawer-paper": { width: drawerWidth } }}
          >
            {sidebar}
          </Drawer>
        </>
      )}

      <Box component="main" sx={{ flexGrow: 1, minWidth: 0 }}>
        <Toolbar sx={{ display: { md: hideNav ? "flex" : "none" } }} />
        <Container maxWidth="lg" sx={{ py: { xs: 3, md: 6 }, px: { xs: 2, md: 5 } }}>
          <Outlet />
        </Container>
      </Box>
    </Box>
  );
}

function NavList({ title, items, onNavigate }: { title?: string; items: NavItem[]; onNavigate: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <List
      dense
      subheader={
        title && (
          <ListSubheader disableSticky sx={{ bgcolor: "transparent", lineHeight: "32px", mt: 2, typography: "overline", color: "text.secondary" }}>
            {title}
          </ListSubheader>
        )
      }
      sx={{ display: "grid", gap: 0.5 }}
    >
      {items.map((item) => {
        const selected = pathname === item.to || pathname.startsWith(`${item.to}/`);
        return (
          <ListItemButton
            key={item.to}
            component={Link}
            to={item.to}
            selected={selected}
            onClick={onNavigate}
            sx={{
              borderRadius: "10px",
              py: 1,
              color: "text.secondary",
              "& .MuiListItemIcon-root": { color: "inherit", minWidth: 38 },
              "&:hover": { bgcolor: "action.hover", color: "text.primary" },
              "&.Mui-selected": {
                color: "text.primary",
                bgcolor: "action.selected",
                "& .MuiListItemIcon-root": { color: "secondary.main" },
                "&::before": {
                  content: '""',
                  position: "absolute",
                  insetBlock: 0,
                  left: (t) => t.spacing(-2),
                  width: 4,
                  borderRadius: "0 4px 4px 0",
                  bgcolor: "secondary.main",
                },
                "&:hover": { bgcolor: "action.selected" },
              },
            }}
          >
            <ListItemIcon>{item.icon}</ListItemIcon>
            <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: selected ? 600 : 500, fontSize: "0.9rem" } } }} />
          </ListItemButton>
        );
      })}
    </List>
  );
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const logout = useMutation({
    ...logoutMutation(),
    onSettled: async () => {
      queryClient.clear();
      await navigate({ to: "/anmelden" });
    },
  });

  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-label={`Konto ${me.user.displayName}`}
        sx={{
          gap: 1.5,
          p: compact ? 0.5 : 1.25,
          borderRadius: "14px",
          justifyContent: "flex-start",
          textAlign: "left",
          border: compact ? 0 : 1,
          borderColor: "divider",
          bgcolor: compact ? "transparent" : "background.paper",
          "&:hover": { bgcolor: "action.hover" },
        }}
      >
        <UserAvatar name={me.user.displayName} size={compact ? 32 : 36} />
        {!compact && (
          <>
            <Box sx={{ minWidth: 0, flexGrow: 1 }}>
              <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                {me.user.displayName}
              </Typography>
              <Typography variant="caption" color="textSecondary" noWrap component="div">
                {me.user.username}
              </Typography>
            </Box>
            <UnfoldMoreIcon fontSize="small" sx={{ color: "text.secondary" }} />
          </>
        )}
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { sx: { minWidth: 220, mt: -1 } } }}
      >
        <MenuItem component={Link} to="/passwort" onClick={() => setAnchor(null)}>
          <ListItemIcon>
            <KeyOutlinedIcon fontSize="small" />
          </ListItemIcon>
          Passwort ändern
        </MenuItem>
        <MenuItem onClick={() => logout.mutate({})}>
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Abmelden
        </MenuItem>
      </Menu>
    </>
  );
}
