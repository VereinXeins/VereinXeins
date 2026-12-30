import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link as RouterLink } from "@tanstack/react-router";
import { useState } from "react";

import type { DepartmentInfo } from "../../api/gen";
import { listDepartmentPermissionsOptions, listPermissionsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useTenant } from "../auth/session";
import { PermissionsDialog } from "../departments/PermissionsDialog";
import { matchesStandard } from "../departments/suggestions";
import { useDepartments } from "../departments/useDepartments";
import { EntryList } from "./EntryList";

export function PermissionsStep() {
  const { id: tenantId } = useTenant();
  const path = { tenantId };
  const departments = useDepartments(tenantId);
  const catalog = useQuery(listPermissionsOptions({ path }));
  const grants = useQuery(listDepartmentPermissionsOptions({ path }));
  const [editing, setEditing] = useState<DepartmentInfo | null>(null);

  const describe = (d: DepartmentInfo) => {
    const permissions = grants.data?.find((g) => g.department === d.key)?.permissions ?? [];
    const what = d.standard
      ? matchesStandard(catalog.data ?? [], d.key, permissions)
        ? "Entspricht unserem Standard"
        : "Angepasst"
      : `Eigenes Ressort, ${permissions.length === 0 ? "keine Rechte" : permissions.length === 1 ? "1 Recht" : `${permissions.length} Rechte`}`;
    return d.active ? what : `${what} · inaktiv`;
  };

  return (
    <Stack spacing={2}>
      <div>
        <Typography variant="h6" component="h3">
          Wer darf was?
        </Typography>
        <Typography color="textSecondary">
          Was jemand im Verein darf, hängt an seinen Ressorts. Die zehn Standardressorts bringen unseren Standard mit, zum Beispiel verwaltet der Vorstand Bereiche und liest das Protokoll. Passt das für
          euch, übernimm den Standard. Ändern könnt ihr die Rechte jederzeit, auch später unter{" "}
          <Link component={RouterLink} to={`/vereine/${tenantId}/ressorts`}>
            Ressorts & Rechte
          </Link>
          . Dort legt ihr auch eigene Ressorts an.
        </Typography>
      </div>
      <ErrorAlert error={departments.error} />
      <EntryList
        label="Ressorts"
        entries={departments.list.map((d, i) => ({
          key: i,
          title: d.name,
          text: describe(d),
          action: (
            <Button size="large" aria-label={`Rechte von ${d.name} ändern`} onClick={() => setEditing(d)}>
              Rechte ändern
            </Button>
          ),
        }))}
      />
      {editing && <PermissionsDialog department={editing} onClose={() => setEditing(null)} />}
    </Stack>
  );
}
