import CheckIcon from "@mui/icons-material/Check";
import HourglassEmptyOutlinedIcon from "@mui/icons-material/HourglassEmptyOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Task, TaskDetail, TaskStatus } from "../../api/gen";
import { getTaskQueryKey, updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { settled, useTaskChange } from "./changes";
import { asksFirst, type AskedStatus } from "./columns";
import { isClosed } from "./labels";
import { useTaskSpace } from "./space";
import { StatusDialog } from "./StatusDialog";
import { useColumns } from "./useColumns";

export function StatusPanel({ task }: { task: Task }) {
  const { tenantId = "" } = useTaskSpace();
  const path = { tenantId, taskId: task.id };
  const queryClient = useQueryClient();
  const { names } = useColumns();
  const change = useTaskChange(task.id, updateTaskStatusMutation(), ({ task: { status, waitingFor, waitingWhat } }) => [status, waitingFor, waitingWhat]);
  const [asking, setAsking] = useState<{ task: Task; status: AskedStatus }>();

  const choose = async (status: TaskStatus) => {
    // A step ticked off just before counts.
    await settled(queryClient, task.id);
    const now = queryClient.getQueryData<TaskDetail>(getTaskQueryKey({ path }))?.task ?? task;
    if (asksFirst(now, status)) {
      change.reset();
      setAsking({ task: now, status });
    } else {
      change.mutate({ path, body: { status } });
    }
  };

  if (!task.canEdit && !task.waitingFor) {
    return null;
  }
  return (
    <Stack spacing={1.5} sx={{ gridColumn: "1 / -1" }}>
      {task.canEdit && (
        <Stack direction={{ xs: "row", md: "column" }} spacing={1.5}>
          <TextField select fullWidth size="small" label="Status" value={change.isPending ? change.variables.body.status : task.status} onChange={(e) => void choose(e.target.value as TaskStatus)}>
            {Object.entries(names).map(([status, name]) => (
              <MenuItem key={status} value={status}>
                {name}
              </MenuItem>
            ))}
          </TextField>
          {isClosed(task.status) ? (
            <Button variant="outlined" startIcon={<ReplayIcon />} onClick={() => void choose("open")} sx={{ flexShrink: 0 }}>
              Wieder öffnen
            </Button>
          ) : (
            <Button variant="contained" startIcon={<CheckIcon />} onClick={() => void choose("done")} sx={{ flexShrink: 0 }}>
              Aufgabe erledigt
            </Button>
          )}
        </Stack>
      )}
      <ErrorAlert error={change.error} />
      {task.waitingFor && (
        <Alert
          severity="warning"
          icon={<HourglassEmptyOutlinedIcon />}
          action={
            task.canEdit && (
              <Button color="inherit" size="small" onClick={() => void choose("waiting")}>
                Ändern
              </Button>
            )
          }
        >
          Wartet auf <strong>{task.waitingFor}</strong>
          {task.waitingWhat && `: ${task.waitingWhat}`}
        </Alert>
      )}
      {asking && <StatusDialog {...asking} tenantId={tenantId} onClose={() => setAsking(undefined)} />}
    </Stack>
  );
}
