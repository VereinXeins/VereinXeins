import Button from "@mui/material/Button";
import List from "@mui/material/List";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import { useTenant } from "../features/auth/session";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { runsPath } from "../processes/access";
import { ErrorAlert } from "../shared/ErrorAlert";
import { Panel } from "../shared/Panel";
import { useOwnWork } from "./useOwnWork";

const shown = 4;

export function MyTasksPanel() {
  const tenant = useTenant();
  const { rows, pending, error } = useOwnWork();
  // Without the tasks app function there is no page with everything, only the runs.
  const hasPage = canSeeTasks(tenant);

  return (
    <Panel
      title="Meine Aufgaben"
      action={
        <Button size="small" component={Link} to={hasPage ? `/vereine/${tenant.id}/aufgaben` : runsPath(tenant.id)}>
          {!hasPage ? "Prozesse öffnen" : rows.length > shown ? `Alle ${rows.length}` : "Öffnen"}
        </Button>
      }
    >
      <ErrorAlert error={error} />
      {rows.length === 0 && !pending && !error && <Typography color="textSecondary">Für dich ist gerade nichts zu tun.</Typography>}
      {rows.length > 0 && (
        <List disablePadding sx={{ mx: -3, mb: -3 }}>
          {rows.slice(0, shown)}
        </List>
      )}
    </Panel>
  );
}
