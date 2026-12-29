import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { Area } from "../../api/gen";
import { listAreasOptions } from "../../api/gen/@tanstack/react-query.gen";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { ListPage } from "../../shared/ListPage";
import { PagedList } from "../../shared/PagedList";
import { can } from "../../shared/permissions";
import { TenantIcon } from "../../shared/TenantIcon";
import { useTenant } from "../auth/session";
import { AreaDialog } from "./AreaDialog";
import { OfficesTable } from "./OfficesTable";

export function AreasPage() {
  const tenant = useTenant();
  const editable = can(tenant, "areas.manage");
  const areas = useQuery(listAreasOptions({ path: { tenantId: tenant.id } }));
  const [editing, setEditing] = useState<Area | "new" | null>(null);

  return (
    <ListPage
      icon={<AccountTreeOutlinedIcon />}
      title="Bereiche & Ämter"
      description={`Abteilungen und Sparten von ${tenant.name} mit Ämtern, Inhabern und Vertretungen.`}
      action={
        editable && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
            Bereich anlegen
          </Button>
        )
      }
    >
      <ErrorAlert error={areas.error} />
      {areas.isPending && <CircularProgress />}
      {areas.data?.length === 0 && <EmptyState icon={<AccountTreeOutlinedIcon />} title="Noch keine Bereiche vorhanden" text="Bereiche sind Abteilungen, Sparten oder Teams. Ämter gehören immer zu einem Bereich." />}

      {areas.data && areas.data.length > 0 && (
        <PagedList label="Bereiche" variant="stack">
          <Stack spacing={3}>
            {areas.data.map((area) => (
              <Card key={area.id} sx={{ opacity: area.active ? 1 : 0.85, overflow: "clip" }}>
                <Stack direction="row" spacing={2} sx={{ alignItems: "center", px: 3, pt: 2.5, pb: 2 }}>
                  <TenantIcon kind={tenant.kind} size={44} />
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="h6" component="h2" noWrap>
                      {area.name}
                    </Typography>
                    {!area.active && <Chip size="small" color="warning" variant="outlined" label="inaktiv" />}
                  </Box>
                  {editable && (
                    <Tooltip title="Bereich bearbeiten">
                      <IconButton onClick={() => setEditing(area)} aria-label={`${area.name} bearbeiten`}>
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
                <OfficesTable area={area} editable={editable} />
              </Card>
            ))}
          </Stack>
        </PagedList>
      )}

      {editing && <AreaDialog area={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </ListPage>
  );
}
