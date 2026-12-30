import HourglassEmptyOutlinedIcon from "@mui/icons-material/HourglassEmptyOutlined";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Task, TaskDetail } from "../../api/gen";
import { getTaskOptions, updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { statusLabel } from "./labels";
import { useTaskUpdates } from "./queries";

export type AskedStatus = "waiting" | "done" | "discarded";

const texts = {
  waiting: { title: "Wartet auf Zulieferung", subtitle: "Wer muss zuerst etwas liefern?", action: "Speichern" },
  done: { title: "Aufgabe abschließen?", subtitle: undefined, action: "Trotzdem abschließen" },
  discarded: { title: "Aufgabe verwerfen?", subtitle: undefined, action: "Verwerfen" },
};

export function StatusDialog({ task: current, status, onClose }: { task: Task; status: AskedStatus; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  // The version sent has to belong to what the dialog started with, not to what a refetch has loaded since.
  const [task] = useState(current);
  const [waitingFor, setWaitingFor] = useState(task.waitingFor ?? "");
  const [waitingWhat, setWaitingWhat] = useState(task.waitingWhat ?? "");
  const updates = useTaskUpdates();
  const path = { tenantId, taskId: task.id };
  const { version, latest, onError } = useEditBase<Task>(task, async () => (await queryClient.fetchQuery(getTaskOptions({ path }))).task);
  const update = useMutation({
    ...updateTaskStatusMutation(),
    onError,
    onSuccess: async (detail: TaskDetail) => {
      await updates.onSuccess(detail);
      onClose();
    },
  });
  const { stepsTotal, stepsDone } = latest ?? task;
  const openSteps = stepsTotal - stepsDone;
  const { title, subtitle, action } = texts[status];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ path, body: { version, status, ...(status === "waiting" && { waitingFor, waitingWhat: waitingWhat || undefined }) } });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={status === "waiting" ? <HourglassEmptyOutlinedIcon /> : <TaskAltOutlinedIcon />} title={title} subtitle={subtitle} />
        <DialogContent inert={update.isPending}>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={update.error} />
            {latest && <LatestState fields={{ Status: statusLabel[latest.status], "Wartet auf": latest.waitingFor, "Es fehlt": latest.waitingWhat }} />}
            {status === "done" && openSteps > 0 && <Typography>{openSteps === 1 ? "Ein Teilschritt ist" : `${openSteps} Teilschritte sind`} noch offen.</Typography>}
            {status === "discarded" && <Typography>Die Aufgabe wird nicht mehr gebraucht? Sie bleibt erhalten und lässt sich später wieder öffnen.</Typography>}
            {status === "waiting" && (
              <>
                <TextField label="Auf wen wartest du?" placeholder="z. B. Staffelleitung" autoFocus required value={waitingFor} onChange={(e) => setWaitingFor(e.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} />
                <TextField label="Was fehlt?" value={waitingWhat} onChange={(e) => setWaitingWhat(e.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={update.isPending} disabled={status === "waiting" && !waitingFor.trim()}>
            {latest ? "Trotzdem speichern" : action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
