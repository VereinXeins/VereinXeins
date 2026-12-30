import CheckIcon from "@mui/icons-material/Check";
import HourglassEmptyOutlinedIcon from "@mui/icons-material/HourglassEmptyOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import type { Task, TaskStatus } from "../../api/gen";
import { updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { Panel } from "../../shared/Panel";
import { isClosed, statusLabel } from "./labels";
import { useTaskUpdates } from "./queries";
import { StatusChip } from "./StatusChip";
import { StatusDialog, type AskedStatus } from "./StatusDialog";

export function StatusPanel({ task }: { task: Task }) {
  const { id: tenantId } = useTenant();
  const updates = useTaskUpdates();
  const [asking, setAsking] = useState<AskedStatus>();
  const update = useMutation({ ...updateTaskStatusMutation(), ...updates });

  const choose = (status: TaskStatus) => {
    update.reset();
    if (status === "waiting" || status === "discarded" || (status === "done" && task.stepsDone < task.stepsTotal)) {
      setAsking(status);
    } else {
      update.mutate({ path: { tenantId, taskId: task.id }, body: { status, version: task.version } });
    }
  };

  return (
    <Panel title="Status" action={!task.canEdit && <StatusChip status={task.status} />}>
      <Stack spacing={2}>
        <ErrorAlert error={update.error} />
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
            <TextField select size="small" label="Status" value={task.status} disabled={update.isPending} onChange={(e) => choose(e.target.value as TaskStatus)} sx={{ minWidth: 240 }}>
              {Object.entries(statusLabel).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            {isClosed(task.status) ? (
              <Button variant="outlined" startIcon={<ReplayIcon />} loading={update.isPending} onClick={() => choose("open")}>
                Wieder öffnen
              </Button>
            ) : (
              <Button variant="contained" startIcon={<CheckIcon />} loading={update.isPending} onClick={() => choose("done")}>
                Aufgabe erledigt
              </Button>
            )}
          </Stack>
        )}
      </Stack>
      {asking && <StatusDialog task={task} status={asking} onClose={() => setAsking(undefined)} />}
    </Panel>
  );
}
