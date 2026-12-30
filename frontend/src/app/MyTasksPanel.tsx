import Button from "@mui/material/Button";
import List from "@mui/material/List";
import Typography from "@mui/material/Typography";
import { createLink } from "@tanstack/react-router";

import { useTenant } from "../features/auth/session";
import { ErrorAlert } from "../shared/ErrorAlert";
import { Panel } from "../shared/Panel";
import { useOwnWork } from "./useOwnWork";

const shown = 4;
const ButtonLink = createLink(Button);

export function MyTasksPanel() {
  const tenant = useTenant();
  const { rows, pending, error } = useOwnWork();

  return (
    <Panel
      title="Meine Aufgaben"
      action={
        <ButtonLink size="small" to="/meine-aufgaben" search={{ verein: tenant.id }}>
          {rows.length > shown ? `Alle ${rows.length}` : "Öffnen"}
        </ButtonLink>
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
