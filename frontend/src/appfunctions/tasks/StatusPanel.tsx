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
import { Panel } from "../../shared/Panel";
import { isClosed } from "./labels";
import { useTaskSpace } from "./space";
import { StatusChip } from "./StatusChip";
import { useColumns } from "./useColumns";
import { useMoveTask } from "./useMoveTask";

export function StatusPanel({ task }: { task: Task }) {
  const { tenantId = "" } = useTaskSpace();
  const { names } = useColumns();
  const { move, isPending, error, dialog } = useMoveTask();
  const pending = isPending(task.id);
  const choose = (status: TaskStatus) => move(task, tenantId, status);

  return (
    <Panel title="Status" action={!task.canEdit && <StatusChip status={task.status} />}>
      <Stack spacing={2}>
        <ErrorAlert error={error} />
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
        {task.canEdit && (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField select size="small" label="Status" value={task.status} disabled={pending} onChange={(e) => choose(e.target.value as TaskStatus)} sx={{ minWidth: 240 }}>
              {Object.entries(names).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            {isClosed(task.status) ? (
              <Button variant="outlined" startIcon={<ReplayIcon />} loading={pending} onClick={() => choose("open")}>
                Wieder öffnen
              </Button>
            ) : (
              <Button variant="contained" startIcon={<CheckIcon />} loading={pending} onClick={() => choose("done")}>
                Aufgabe erledigt
              </Button>
            )}
          </Stack>
        )}
      </Stack>
      {dialog}
    </Panel>
  );
}
