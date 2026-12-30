import AccountCircleOutlinedIcon from "@mui/icons-material/AccountCircleOutlined";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";
import UnfoldMoreIcon from "@mui/icons-material/UnfoldMore";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Chip from "@mui/material/Chip";
import Container from "@mui/material/Container";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import type { PaperProps } from "@mui/material/Paper";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { Link, Outlet, useMatches } from "@tanstack/react-router";
import { useState } from "react";

import { hasErrorCode } from "../api/errors";
import { logoutMutation } from "../api/gen/@tanstack/react-query.gen";
import { TaskWindow } from "../appfunctions/tasks/TaskWindow";
import { AccountChangedDialog } from "../features/auth/AccountChangedDialog";
import { useMe } from "../features/auth/session";
import { useOwnPicture } from "../features/profile/useOwnPicture";
import { BrandMark } from "../shared/BrandMark";
import { ColorModeToggle } from "../shared/ColorModeToggle";
import { UserAvatar } from "../shared/UserAvatar";
import { AdminNavigation } from "./AdminNavigation";
import { useCurrentTenant } from "./currentTenant";
import { Navigation } from "./Navigation";

const drawerWidth = 264;

const sidebarSlotProps = { paper: { "data-color-scheme": "dark" } as PaperProps };

export function AppShell() {
  const me = useMe();
  const [mobileOpen, setMobileOpen] = useState(false);
  const hideNav = me.user.mustChangePassword;
  const tenant = useCurrentTenant();
  const inAdminArea = useMatches({ select: (matches) => matches.some((m) => m.routeId === "/authed/betrieb") });
  const closeMenu = () => setMobileOpen(false);

  const sidebar = (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", p: 2 }}>
      <Box sx={{ px: 1, py: 1.5, mb: 2 }}>
        <BrandMark />
      </Box>
      {inAdminArea ? <AdminNavigation onNavigate={closeMenu} /> : <Navigation tenant={tenant} tenants={me.tenants} onNavigate={closeMenu} />}
      <Box sx={{ flexGrow: 1, minHeight: 24 }} />
      {inAdminArea && (
        <Button component={Link} to="/" onClick={closeMenu} variant="outlined" startIcon={<ArrowBackIcon />} sx={{ mb: 1.5, flexShrink: 0 }}>
          Zurück zu den Vereinen
        </Button>
      )}
      {!inAdminArea && me.user.operator && (
        <Button component={Link} to="/betrieb/vereine" onClick={closeMenu} variant="outlined" startIcon={<AdminPanelSettingsOutlinedIcon />} sx={{ mb: 1.5, flexShrink: 0 }}>
          Admin-Bereich
        </Button>
      )}
      <Box sx={{ mb: 1.5 }}>
        <ColorModeToggle fullWidth />
      </Box>
      <UserMenu onNavigate={closeMenu} />
    </Box>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100dvh" }}>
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
          {inAdminArea && <Chip size="small" variant="outlined" color="secondary" label="Admin" />}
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
        <Container maxWidth="lg" sx={{ "&:has([data-wide])": { maxWidth: "none", p: 2, "--page-inset": { xs: "88px", sm: "96px", md: "32px" } }, py: { xs: 3, md: 6 }, px: { xs: 2, md: 5 }, "--nav-width": { xs: "0px", md: `${drawerWidth}px` }, "--app-bar-height": { xs: "56px", sm: "64px", md: "0px" }, "--page-inset": { xs: "104px", sm: "112px", md: "96px" } }}>
          <Outlet />
        </Container>
      </Box>
      {!hideNav && <TaskWindow />}
      <AccountChangedDialog />
    </Box>
  );
}

function UserMenu({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const me = useMe();
  const picture = useOwnPicture();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const logout = useMutation({
    ...logoutMutation(),
    // Loading the page anew ends work that is still running for this account.
    onSettled: (_, error) => {
      if (!hasErrorCode(error, "account_changed")) {
        window.location.assign("/anmelden");
      }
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
        <UserAvatar name={me.user.displayName} picture={picture} size={compact ? 32 : 36} />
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
        {!me.user.mustChangePassword && (
          <MenuItem
            component={Link}
            to="/profil"
            onClick={() => {
              setAnchor(null);
              onNavigate?.();
            }}
          >
            <ListItemIcon>
              <AccountCircleOutlinedIcon fontSize="small" />
            </ListItemIcon>
            Mein Profil
          </MenuItem>
        )}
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
