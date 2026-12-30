import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";

import type { Process, ProcessRun } from "../api/gen";
import { getProcessRunOptions, startProcessRunMutation, updateProcessRunMutation } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { DialogHeader } from "../shared/DialogHeader";
import { ErrorAlert } from "../shared/ErrorAlert";
import { formatDate, standardDepartmentLabel } from "../shared/format";
import { LatestState } from "../shared/LatestState";
import { useEditBase } from "../shared/useEditBase";
import { runsPath } from "./access";
import { useRunUpdates } from "./queries";

export function StartRunDialog({ processes, onClose }: { processes: Process[]; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const navigate = useNavigate();
  const updates = useRunUpdates();
  const [key, setKey] = useState(processes[0]?.key ?? "");
  const [title, setTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const process = processes.find((p) => p.key === key);
  const start = useMutation({
    ...startProcessRunMutation(),
    onSuccess: async (detail) => {
      await updates.onSuccess(detail);
      onClose();
      await navigate({ to: `${runsPath(tenantId)}/${detail.run.id}` });
    },
  });

  return (
    <RunForm
      heading="Prozess starten"
      subtitle="Du bist danach für ihn verantwortlich"
      action="Starten"
      fields={{ title, setTitle, eventDate, setEventDate }}
      pending={start.isPending}
      error={start.error}
      onSubmit={() => start.mutate({ path: { tenantId }, body: { process: key, title, eventDate } })}
      onClose={onClose}
    >
      <TextField select label="Welcher Prozess?" value={key} onChange={(e) => setKey(e.target.value)} helperText={process?.description}>
        {processes.map((p) => (
          <MenuItem key={p.key} value={p.key}>
            {p.name}
          </MenuItem>
        ))}
      </TextField>
      {process && process.unstaffedDepartments.length > 0 && (
        <Alert severity="warning">
          Diese Ressorts haben Schritte, aber noch niemanden, der sie erledigt: {process.unstaffedDepartments.map((d) => standardDepartmentLabel[d] ?? d).join(", ")}. Du kannst trotzdem starten. Admins ordnen Ressorts unter „Konten“ zu.
        </Alert>
      )}
    </RunForm>
  );
}

export function EditRunDialog({ run: current, onClose }: { run: ProcessRun; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const updates = useRunUpdates();
  // The version sent has to belong to the values the form started with, not to what a refetch has loaded since.
  const [run] = useState(current);
  const [title, setTitle] = useState(run.title);
  const [eventDate, setEventDate] = useState(run.eventDate);
  const path = { tenantId, runId: run.id };
  const { version, latest, onError } = useEditBase<ProcessRun>(run, async () => (await queryClient.fetchQuery(getProcessRunOptions({ path }))).run);
  const update = useMutation({
    ...updateProcessRunMutation(),
    onError,
    onSuccess: async (detail) => {
      await updates.onSuccess(detail);
      onClose();
    },
  });

  return (
    <RunForm
      heading="Durchgang bearbeiten"
      subtitle={run.processName}
      action={latest ? "Trotzdem speichern" : "Speichern"}
      fields={{ title, setTitle, eventDate, setEventDate }}
      dateHint="Die Fristen offener Schritte rücken mit."
      pending={update.isPending}
      error={update.error}
      onSubmit={() => update.mutate({ path, body: { version, title, eventDate } })}
      onClose={onClose}
    >
      {latest && <LatestState fields={{ Titel: latest.title, Stichtag: formatDate(latest.eventDate) }} />}
    </RunForm>
  );
}

type RunFormProps = {
  heading: string;
  subtitle: string;
  action: string;
  fields: { title: string; setTitle: (title: string) => void; eventDate: string; setEventDate: (day: string) => void };
  dateHint?: string;
  pending: boolean;
  error: unknown;
  onSubmit: () => void;
  onClose: () => void;
  children?: ReactNode;
};

function RunForm({ heading, subtitle, action, fields: { title, setTitle, eventDate, setEventDate }, dateHint, pending, error, onSubmit, onClose, children }: RunFormProps) {
  const ready = !!title.trim() && !!eventDate;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) {
      onSubmit();
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<AccountTreeOutlinedIcon />} title={heading} subtitle={subtitle} />
        <DialogContent inert={pending}>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={error} />
            {children}
            <TextField label="Titel" placeholder="z. B. Sommerausflug" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} />
            <TextField
              label="Stichtag"
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              helperText={dateHint ?? "Der Tag, um den es geht. Daraus ergeben sich die Fristen der Schritte."}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={pending} disabled={!ready}>
            {action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
