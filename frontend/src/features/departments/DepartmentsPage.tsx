import AddIcon from "@mui/icons-material/Add";
import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { DepartmentInfo } from "../../api/gen";
import { updateDepartmentMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { ListPage } from "../../shared/ListPage";
import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";
import { useTenant } from "../auth/session";
import { DepartmentDialog } from "./DepartmentDialog";
import { useDepartments } from "./useDepartments";

export function DepartmentsPage() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const departments = useDepartments(tenant.id);
  const { rows, pager } = usePages(departments.list);
  const [editing, setEditing] = useState<DepartmentInfo | "new" | null>(null);

  // Someone else may have changed the department; the reloaded list then shows what applies now.
  const refresh = () => queryClient.invalidateQueries();
  const toggle = useMutation({ ...updateDepartmentMutation(), onSettled: refresh });
  const setActive = (d: DepartmentInfo, active: boolean) =>
    toggle.mutate({ path: { tenantId: tenant.id, department: d.key }, body: { version: d.version, name: d.name, active } });

  return (
    <ListPage
      icon={<BusinessCenterOutlinedIcon />}
      title="Ressorts & Rechte"
      description="Wofür jemand im Verein zuständig ist und was er dafür darf. Die Standardressorts kommen in Prozessen vor und behalten ihren Namen. Eigene könnt ihr ergänzen. Die Rechte stellt ihr für jedes Ressort ein."
      action={
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
          Ressort anlegen
        </Button>
      }
    >
      <ErrorAlert error={departments.error ?? toggle.error} />
      {departments.isPending && <CircularProgress />}

      {departments.list.length > 0 && (
        <PagedList label="Ressorts" pager={pager}>
          <List disablePadding>
            {rows.map((d) => (
              <ListItem key={d.key} aria-label={d.name} divider sx={{ gap: 2, flexWrap: "wrap", py: 1.5 }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
                    <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{d.name}</Typography>
                    {d.standard && <Chip size="small" variant="outlined" color="secondary" label="Standard" />}
                    {!d.active && <Chip size="small" variant="outlined" label="inaktiv" />}
                  </Stack>
                  {!d.active && (
                    <Typography variant="body2" color="textSecondary">
                      Zählt zurzeit nicht und gibt keine Rechte, bleibt aber zugeordnet.
                    </Typography>
                  )}
                </Box>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                  {!d.standard && (
                    <>
                      <Button size="small" onClick={() => setEditing(d)} aria-label={`${d.name} umbenennen`}>
                        Umbenennen
                      </Button>
                      <Button size="small" loading={toggle.isPending && toggle.variables?.path.department === d.key} onClick={() => setActive(d, !d.active)} aria-label={`${d.name} ${d.active ? "deaktivieren" : "aktivieren"}`}>
                        {d.active ? "Deaktivieren" : "Aktivieren"}
                      </Button>
                    </>
                  )}
                  <Button size="small" variant="outlined" component={Link} to={`/vereine/${tenant.id}/ressorts/${d.key}`} aria-label={`Rechte von ${d.name}`}>
                    Rechte
                  </Button>
                </Stack>
              </ListItem>
            ))}
          </List>
        </PagedList>
      )}

      {editing && <DepartmentDialog department={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </ListPage>
  );
}
