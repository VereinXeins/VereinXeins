import CheckIcon from "@mui/icons-material/Check";
import HourglassEmptyOutlinedIcon from "@mui/icons-material/HourglassEmptyOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";

import type { Task, TaskStatus } from "../../api/gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { AsksFirst, useStatusChange } from "./changes";
import { isClosed } from "./labels";
import { useTaskSpace } from "./space";
import { StatusDialog } from "./StatusDialog";
import { useColumns } from "./useColumns";

export function StatusPanel({ task }: { task: Task }) {
  const { tenantId = "" } = useTaskSpace();
  const { names } = useColumns();
  const change = useStatusChange(task.id);
  const asked = change.error instanceof AsksFirst ? change.error : undefined;
  const choose = (status: TaskStatus) => change.mutate({ path: { tenantId, taskId: task.id }, status });

  if (!task.canEdit && !task.waitingFor && !change.isPending && !change.error) {
    return null;
  }
  return (
    <Stack spacing={1.5} data-unsaved={change.isPending || change.error ? "Status" : undefined} sx={{ gridColumn: "1 / -1" }}>
      {task.canEdit && (
        <Stack direction={{ xs: "row", md: "column" }} spacing={1.5}>
          <TextField select fullWidth size="small" label="Status" value={change.isPending ? change.variables.status : task.status} onChange={(e) => choose(e.target.value as TaskStatus)}>
            {Object.entries(names).map(([status, name]) => (
              <MenuItem key={status} value={status}>
                {name}
              </MenuItem>
            ))}
          </TextField>
          {isClosed(task.status) ? (
            <Button variant="outlined" startIcon={<ReplayIcon />} onClick={() => choose("open")} sx={{ flexShrink: 0 }}>
              Wieder öffnen
            </Button>
          ) : (
            <Button variant="contained" startIcon={<CheckIcon />} onClick={() => choose("done")} sx={{ flexShrink: 0 }}>
              Aufgabe erledigt
            </Button>
          )}
        </Stack>
      )}
      <ErrorAlert error={!asked && change.error} />
      {task.waitingFor && (
        <Alert
          severity="warning"
          icon={<HourglassEmptyOutlinedIcon />}
          action={
            task.canEdit && (
              <Button color="inherit" size="small" onClick={() => choose("waiting")}>
                Ändern
              </Button>
            )
          }
        >
          Wartet auf <strong>{task.waitingFor}</strong>
          {task.waitingWhat && `: ${task.waitingWhat}`}
        </Alert>
      )}
      {asked && <StatusDialog task={asked.task} status={asked.status} tenantId={tenantId} onClose={change.reset} />}
    </Stack>
  );
}
