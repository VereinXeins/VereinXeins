import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";

import type { OwnOffice, TenantOverview } from "../../api/gen";
import { getOverviewOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useDepartments } from "../departments/useDepartments";
import { roleLabel } from "../../shared/format";
import { TenantIcon } from "../../shared/TenantIcon";

export function OwnTenants() {
  const overview = useQuery(getOverviewOptions());

  return (
    <Stack spacing={2.5} divider={<Divider />}>
      {overview.error && <ErrorAlert error={overview.error} />}
      {overview.isPending && <CircularProgress />}
      {overview.data?.length === 0 && <Typography color="textSecondary">Dein Konto gehört zurzeit zu keinem Verein.</Typography>}
      {overview.data?.map((entry) => (
        <OwnTenant key={entry.tenant.id} {...entry} />
      ))}
      {overview.data && overview.data.length > 0 && (
        <Typography color="textSecondary">Stimmt hier etwas nicht? Dann wende dich an einen Admin deines Vereins.</Typography>
      )}
    </Stack>
  );
}

const officeLabel = (o: OwnOffice) => `${o.name} (${o.deputy ? "Vertretung, " : ""}${o.areaName})`;

function OwnTenant({ tenant, offices }: TenantOverview) {
  const departments = useDepartments(tenant.id);
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start" }}>
      <TenantIcon kind={tenant.kind} />
      <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
        <Typography component="h3" sx={{ fontWeight: 600 }}>
          {tenant.name}
        </Typography>
        <Typography>Rolle: {roleLabel[tenant.role]}</Typography>
        <Typography>Ressorts: {tenant.departments.map(departments.nameOf).join(", ") || "keine"}</Typography>
        <Typography>Ämter: {offices.map(officeLabel).join(", ") || "keine"}</Typography>
      </Box>
    </Stack>
  );
}
