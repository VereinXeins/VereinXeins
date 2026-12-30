import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import { useState, type FormEvent } from "react";

import type { Channel, ProcessStep, ProcessValues } from "../api/gen";
import { DialogHeader } from "../shared/DialogHeader";
import { ErrorAlert } from "../shared/ErrorAlert";
import { FieldInputs } from "./fields";
import { formOf, valuesOf } from "./fieldValues";

type Props = { step: ProcessStep; channels: Channel[]; pending: boolean; error: unknown; onSubmit: (result: ProcessValues) => void; onClose: () => void };

export function CompleteStepDialog({ step, channels, pending, error, onSubmit, onClose }: Props) {
  const [form, setForm] = useState(() => formOf(step.resultFields, {}));
  const result = valuesOf(step.resultFields, form, channels);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (result) {
      onSubmit(result);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<TaskAltOutlinedIcon />} title={step.title} subtitle="Was ist herausgekommen?" />
        <DialogContent inert={pending}>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={error} />
            <FieldInputs fields={step.resultFields} form={form} onChange={setForm} channels={channels} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={pending} disabled={!result}>
            Erledigt
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
