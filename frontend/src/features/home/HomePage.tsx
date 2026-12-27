import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";
import RouteOutlinedIcon from "@mui/icons-material/RouteOutlined";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import type { OwnOffice, Tenant, TenantOverview } from "../../api/gen";
import { getOverviewOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { roleLabel, tenantKindLabel } from "../../shared/format";
import { HeroBanner } from "../../shared/HeroBanner";
import { IconBadge } from "../../shared/IconBadge";
import { TenantIcon } from "../../shared/TenantIcon";
import { useMe } from "../auth/session";
import { StatusCard } from "../status/StatusCard";

const upcoming = [
  { icon: <AssignmentOutlinedIcon />, title: "Aufgaben", text: "Fristen, Zuständigkeiten, Erinnerungen" },
  { icon: <RouteOutlinedIcon />, title: "Abläufe", text: "Wiederkehrende Vorgänge Schritt für Schritt" },
  { icon: <FolderOutlinedIcon />, title: "Ablage", text: "Dokumente je Bereich, sauber abgelegt" },
];

const today = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long" });

export function HomePage() {
  const me = useMe();
  const overview = useQuery(getOverviewOptions());
  const offices = overview.data?.flatMap(({ tenant, offices }) => offices.map((office) => ({ office, tenant }))) ?? [];

  return (
    <Stack spacing={4}>
      <HeroBanner overline={today.format(new Date())} title={`Hallo ${me.user.displayName}`} text="Schön, dass du da bist. Hier siehst du deine Ämter und Vereine auf einen Blick." />

      {offices.length > 0 && (
        <section>
          <SectionTitle title="Deine Ämter" />
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" } }}>
            {offices.map(({ office, tenant }) => (
              <OfficeCard key={office.id} office={office} tenant={tenant} />
            ))}
          </Box>
        </section>
      )}

      <section>
        <SectionTitle title="Deine Vereine" />
        <ErrorAlert error={overview.error} />
        {overview.isPending && <CircularProgress />}
        {overview.data?.length === 0 && (
          <Card sx={{ p: 3 }}>
            <Typography color="textSecondary">Dein Konto gehört zurzeit zu keinem Verein.</Typography>
          </Card>
        )}
        <Stack spacing={2}>
          {overview.data?.map((entry) => (
            <TenantCard key={entry.tenant.id} {...entry} />
          ))}
        </Stack>
      </section>

      <section>
        <SectionTitle title="Bald verfügbar" />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
          {upcoming.map((u) => (
            <Card key={u.title} sx={{ p: 2.5, border: "1px dashed", borderColor: "divider", boxShadow: "none", bgcolor: "transparent" }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 1, color: "text.secondary" }}>
                {u.icon}
                <Typography sx={{ fontWeight: 600, color: "text.primary" }}>{u.title}</Typography>
              </Stack>
              <Typography variant="body2" color="textSecondary">
                {u.text}
              </Typography>
            </Card>
          ))}
        </Box>
      </section>

      <StatusCard />
    </Stack>
  );
}

function OfficeCard({ office, tenant }: { office: OwnOffice; tenant: Tenant }) {
  return (
    <Card>
      <CardActionArea component={Link} to={`/vereine/${tenant.id}/bereiche`} sx={{ p: 2.5, height: "100%" }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 1.5 }}>
          <IconBadge>
            <BadgeOutlinedIcon />
          </IconBadge>
          <Typography sx={{ fontWeight: 600, flexGrow: 1 }} noWrap>
            {office.name}
          </Typography>
          {office.deputy && <Chip size="small" variant="outlined" label="Vertretung" />}
        </Stack>
        <Typography variant="body2" color="textSecondary">
          {office.areaName}
        </Typography>
        <Typography variant="body2" color="textSecondary">
          {tenant.name}
        </Typography>
      </CardActionArea>
    </Card>
  );
}

function TenantCard({ tenant, areas }: TenantOverview) {
  return (
    <Card>
      <CardActionArea component={Link} to={`/vereine/${tenant.id}/uebersicht`} sx={{ p: 2.5 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
          <TenantIcon kind={tenant.kind} />
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography sx={{ fontWeight: 600 }} noWrap>
              {tenant.name}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {tenantKindLabel[tenant.kind]}
            </Typography>
          </Box>
          <Chip size="small" color={tenant.role === "admin" ? "primary" : "default"} variant="outlined" label={roleLabel[tenant.role]} />
        </Stack>
        {areas.length === 0 ? (
          <Typography variant="body2" color="textSecondary" sx={{ mt: 2 }}>
            {tenant.role === "admin" ? "Noch keine Bereiche angelegt." : "Dir ist noch kein Bereich zugeordnet. Wende dich an einen Admin."}
          </Typography>
        ) : (
          <Stack direction="row" sx={{ mt: 2, flexWrap: "wrap", gap: 0.75 }}>
            {areas.map((a) => (
              <Chip key={a.id} size="small" variant="outlined" color="secondary" label={a.name} />
            ))}
          </Stack>
        )}
      </CardActionArea>
    </Card>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <Typography variant="overline" component="h2" color="textSecondary" sx={{ display: "block", mb: 1.5 }}>
      {title}
    </Typography>
  );
}
