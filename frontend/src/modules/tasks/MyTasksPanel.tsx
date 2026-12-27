import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { dataWhileAllowed } from "../../api/errors";
import { listTasksOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { Panel } from "../../shared/Panel";
import { isMine } from "./access";
import { TaskList } from "./TaskList";

const shown = 4;

export function MyTasksPanel() {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const tasks = useQuery(listTasksOptions({ path: { tenantId } }));
  const mine = dataWhileAllowed(tasks)?.filter((t) => isMine(t, me.user.id));

  return (
    <Panel
      title="Meine Aufgaben"
      action={
        <Button size="small" component={Link} to={`/vereine/${tenantId}/aufgaben`}>
          {mine && mine.length > shown ? `Alle ${mine.length}` : "Öffnen"}
        </Button>
      }
    >
      <ErrorAlert error={tasks.error} />
      {mine?.length === 0 && <Typography color="textSecondary">Für dich ist gerade nichts zu tun.</Typography>}
      <Box sx={{ mx: -3, mb: mine?.length ? -3 : 0 }}>
        <TaskList tasks={mine?.slice(0, shown) ?? []} />
      </Box>
    </Panel>
  );
}
