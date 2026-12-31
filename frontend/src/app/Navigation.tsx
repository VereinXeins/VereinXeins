import AssignmentIndOutlinedIcon from "@mui/icons-material/AssignmentIndOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import SpaceDashboardOutlinedIcon from "@mui/icons-material/SpaceDashboardOutlined";
import Box from "@mui/material/Box";
import Collapse from "@mui/material/Collapse";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import { Link, useRouterState } from "@tanstack/react-router";
import { useId, useState, type ReactNode } from "react";

import type { Tenant } from "../api/gen";
import { seesOwnWork } from "./myWork";
import { dashboardPage, tenantAdminPages, tenantCategories } from "./tenantPages";
import { TenantSwitcher } from "./TenantSwitcher";

type Page = { to: string; label: string };
type Category = { label: string; icon: ReactNode; pages: Page[] };

const itemSx = {
  borderRadius: "10px",
  py: 1,
  color: "text.secondary",
  "& .MuiListItemIcon-root": { color: "inherit", minWidth: 38 },
  "&:hover": { bgcolor: "action.hover", color: "text.primary" },
  "&.Mui-selected, &.Mui-selected:hover": { color: "text.primary", bgcolor: "action.selected" },
  "&.Mui-selected .MuiListItemIcon-root": { color: "secondary.main" },
};

const goldBar = { content: '""', position: "absolute", insetBlock: 0, width: 4, borderRadius: "0 4px 4px 0", bgcolor: "secondary.main" };

type Props = { tenant?: Tenant; tenants: Tenant[]; onNavigate: () => void };

export function Navigation({ tenant, tenants, onNavigate }: Props) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const base = tenant && `/vereine/${tenant.id}`;
  const categories: Category[] = tenant
    ? tenantCategories(tenant).map((c) => ({ ...c, pages: c.pages.map(({ path, label }) => ({ label, to: `${base}/${path}` })) }))
    : [];
  const adminPages = tenant ? tenantAdminPages(tenant) : [];

  const current = categories
    .flatMap((c) => c.pages)
    .filter((p) => `${pathname}/`.startsWith(`${p.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0]?.to;
  const currentCategory = categories.find((c) => c.pages.some((p) => p.to === current))?.label;

  // A manual choice ends with the next page change, so every page opens with its own category.
  const [choice, setChoice] = useState<{ open?: string }>();
  const [choicePathname, setChoicePathname] = useState(pathname);
  if (choicePathname !== pathname) {
    setChoicePathname(pathname);
    setChoice(undefined);
  }
  const open = choice ? choice.open : currentCategory;

  return (
    <Box component="nav" aria-label="Hauptnavigation">
      <List dense>
        <TopItem to="/" label="Start" icon={<HomeOutlinedIcon />} selected={pathname === "/"} onNavigate={onNavigate} />
        {seesOwnWork(tenants) && (
          <TopItem to="/meine-aufgaben" label="Meine Vereinsaufgaben" icon={<AssignmentIndOutlinedIcon />} selected={pathname === "/meine-aufgaben"} onNavigate={onNavigate} />
        )}
        <TopItem to="/privat" label="Privat" icon={<LockOutlinedIcon />} selected={`${pathname}/`.startsWith("/privat/")} onNavigate={onNavigate} />
      </List>
      {tenant && tenants.length > 1 && <TenantSwitcher current={tenant} tenants={tenants} onNavigate={onNavigate} />}
      {tenant && tenants.length === 1 && (
        <Typography variant="overline" component="div" color="textSecondary" noWrap sx={{ px: 2, mt: 1 }}>
          {tenant.name}
        </Typography>
      )}
      {tenant && (
        <>
          <List dense>
            <TopItem
              to={`${base}/${dashboardPage.path}`}
              label={dashboardPage.label}
              icon={<SpaceDashboardOutlinedIcon />}
              selected={pathname === `${base}/${dashboardPage.path}`}
              onNavigate={onNavigate}
            />
          </List>
          <Section title="Verein">
            {categories.map((category) => {
              const only = category.pages.length === 1 ? category.pages[0] : undefined;
              return only?.label === category.label ? (
                <TopItem key={category.label} to={only.to} label={category.label} icon={category.icon} selected={only.to === current} onNavigate={onNavigate} />
              ) : (
                <CategoryItem
                  key={category.label}
                  category={category}
                  current={category.label === currentCategory ? current : undefined}
                  open={category.label === open}
                  onToggle={() => setChoice({ open: category.label === open ? undefined : category.label })}
                  onNavigate={onNavigate}
                />
              );
            })}
          </Section>
        </>
      )}
      {adminPages.length > 0 && (
        <Section title="Verwaltung">
          {adminPages.map(({ path, label, icon }) => (
            <TopItem key={path} to={`${base}/${path}`} label={label} icon={icon} selected={pathname === `${base}/${path}`} onNavigate={onNavigate} />
          ))}
        </Section>
      )}
    </Box>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <Box sx={{ mt: 1, pt: 1.5, borderTop: 1, borderColor: "divider" }}>
      <Typography id={id} variant="overline" component="h2" color="textSecondary" sx={{ px: 2 }}>
        {title}
      </Typography>
      <List dense disablePadding aria-labelledby={id} sx={{ display: "grid", gap: 0.5 }}>
        {children}
      </List>
    </Box>
  );
}

// By default the router also marks links to parent paths as current, which would announce two current pages.
const currentLink = (selected: boolean) => ({ selected, activeOptions: { exact: true }, "aria-current": selected ? ("page" as const) : undefined });

export function TopItem({ to, label, icon, selected, onNavigate }: Page & { icon: ReactNode; selected: boolean; onNavigate: () => void }) {
  return (
    <ListItem disablePadding>
      <ListItemButton
        component={Link}
        to={to}
        {...currentLink(selected)}
        onClick={onNavigate}
        sx={{ ...itemSx, "&.Mui-selected::before": { ...goldBar, left: (t) => t.spacing(-2) } }}
      >
        <ListItemIcon>{icon}</ListItemIcon>
        <Label text={label} strong={selected} />
      </ListItemButton>
    </ListItem>
  );
}

type CategoryItemProps = { category: Category; current?: string; open: boolean; onToggle: () => void; onNavigate: () => void };

function CategoryItem({ category, current, open, onToggle, onNavigate }: CategoryItemProps) {
  const id = useId();
  const active = current !== undefined;
  return (
    <ListItem disablePadding sx={{ display: "block" }}>
      <ListItemButton
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        sx={{ ...itemSx, ...(active && { color: "text.primary", "& .MuiListItemIcon-root": { color: "secondary.main", minWidth: 38 } }) }}
      >
        <ListItemIcon>{category.icon}</ListItemIcon>
        <Label text={category.label} strong={active || open} />
        <ExpandMoreIcon fontSize="small" sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 200ms" }} />
      </ListItemButton>
      <Collapse in={open} unmountOnExit>
        <List id={id} dense disablePadding sx={{ display: "grid", gap: 0.25, ml: 3.25, pl: 1.5, my: 0.5, borderLeft: 1, borderColor: "divider" }}>
          {category.pages.map((page) => (
            <ListItem key={page.to} disablePadding>
              <ListItemButton
                component={Link}
                to={page.to}
                {...currentLink(page.to === current)}
                onClick={onNavigate}
                sx={{ ...itemSx, py: 0.75, "&.Mui-selected::before": { ...goldBar, width: 3, left: (t) => `calc(${t.spacing(-1.5)} - 2px)`, borderRadius: "3px" } }}
              >
                <Label text={page.label} strong={page.to === current} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      </Collapse>
    </ListItem>
  );
}

function Label({ text, strong }: { text: string; strong: boolean }) {
  return <ListItemText primary={text} slotProps={{ primary: { sx: { fontWeight: strong ? 600 : 500, fontSize: "0.9rem" } } }} />;
}
