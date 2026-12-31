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

import type { Task, TaskDetail, TaskPlace } from "../../api/gen";
import { updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { loadTask } from "./changes";
import type { AskedStatus } from "./columns";
import { useTaskUpdates } from "./queries";
import { useColumns } from "./useColumns";

// Without a title it is the name of the column.
const texts = {
  waiting: { title: undefined, subtitle: "Wer muss zuerst etwas liefern?", action: "Speichern" },
  done: { title: "Aufgabe abschließen?", subtitle: undefined, action: "Trotzdem abschließen" },
  discarded: { title: "Aufgabe verwerfen?", subtitle: undefined, action: "Verwerfen" },
};

type Props = { task: Task; tenantId: string; status: AskedStatus; place?: TaskPlace; onClose: () => void };

export function StatusDialog({ task: current, tenantId, status, place, onClose }: Props) {
  const queryClient = useQueryClient();
  // The version sent has to belong to what the dialog started with, not to what a refetch has loaded since.
  const [task] = useState(current);
  const [waitingFor, setWaitingFor] = useState(task.waitingFor ?? "");
  const [waitingWhat, setWaitingWhat] = useState(task.waitingWhat ?? "");
  const updates = useTaskUpdates();
  const { names } = useColumns();
  const path = { tenantId, taskId: task.id };
  const { version, latest, onError } = useEditBase<Task>(task, async () => (await loadTask(queryClient, path)).task);
  const update = useMutation({
    ...updateTaskStatusMutation(),
    // Waiting for a connection would keep the dialog, which cannot be closed meanwhile.
    networkMode: "always",
    onError: async (error, variables) => {
      // One after the other, or the first would wait for a reload of the second that is paused without a connection.
      await onError(error);
      await updates.onError(error, variables);
    },
    // Closed first, so that the focus is back on the board before the card moves.
    onSuccess: async (detail: TaskDetail, variables) => {
      onClose();
      await updates.onSuccess(detail, variables);
    },
  });
  const { stepsTotal, stepsDone } = latest ?? task;
  const openSteps = stepsTotal - stepsDone;
  const { title = names[status], subtitle, action } = texts[status];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ path, body: { version, status, place, ...(status === "waiting" && { waitingFor, waitingWhat: waitingWhat || undefined }) } });
  };

  return (
    <Dialog open onClose={update.isPending ? undefined : onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={status === "waiting" ? <HourglassEmptyOutlinedIcon /> : <TaskAltOutlinedIcon />} title={title} subtitle={subtitle} />
        <DialogContent inert={update.isPending}>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={update.error} />
            {latest && <LatestState fields={{ Status: names[latest.status], "Wartet auf": latest.waitingFor, "Es fehlt": latest.waitingWhat }} />}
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
          <Button disabled={update.isPending} onClick={onClose}>
            Abbrechen
          </Button>
          <Button type="submit" variant="contained" loading={update.isPending} disabled={status === "waiting" && !waitingFor.trim()}>
            {latest ? "Trotzdem speichern" : action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
