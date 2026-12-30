import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { TaskDetail, TaskStatus, TaskStep, UpdateTaskStepRequest } from "../../api/gen";
import { addTaskStepMutation, deleteTaskStepMutation, orderTaskStepsMutation, updateTaskStatusMutation, updateTaskStepMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Meter } from "../../shared/Meter";
import { Panel } from "../../shared/Panel";
import { DueDate } from "./DueDate";
import { inChargeLabel, isClosed } from "./labels";
import { useTaskUpdates } from "./queries";
import { StepEditor } from "./StepEditor";

export function StepsPanel({ detail: { task, steps } }: { detail: TaskDetail }) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, taskId: task.id };
  const { version } = task;
  const updates = useTaskUpdates();
  const add = useMutation({ ...addTaskStepMutation(), ...updates });
  const update = useMutation({ ...updateTaskStepMutation(), ...updates });
  const order = useMutation({ ...orderTaskStepsMutation(), ...updates });
  const remove = useMutation({ ...deleteTaskStepMutation(), ...updates });
  const finish = useMutation({ ...updateTaskStatusMutation(), ...updates });
  const mutations = [add, update, order, remove, finish];
  const pending = mutations.some((m) => m.isPending);
  const [arranging, setArranging] = useState(false);
  const [title, setTitle] = useState("");
  const next = isClosed(task.status) ? undefined : steps.find((s) => !s.done);

  // An error of an earlier attempt must not stay next to a later success.
  const start = () => mutations.forEach((m) => m.reset());
  // A request without assignment keeps the person and due date of the step.
  const save = (step: TaskStep, change: Partial<Pick<UpdateTaskStepRequest, "title" | "done" | "assignment">>, onSuccess?: () => void) => {
    start();
    update.mutate({ path: { ...path, stepId: step.id }, body: { version, title: step.title, done: step.done, ...change } }, { onSuccess });
  };
  const move = (index: number, by: 1 | -1) => {
    start();
    const ids = steps.map((s) => s.id);
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    order.mutate({ path, body: { version, stepIds: ids } });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || pending) {
      return;
    }
    start();
    add.mutate({ path, body: { version, title } }, { onSuccess: () => setTitle("") });
  };

  return (
    <Panel
      title="Teilschritte"
      action={
        task.canEdit &&
        steps.length > 0 && (
          <Button size="small" onClick={() => setArranging(!arranging)}>
            {arranging ? "Fertig" : "Teilschritte ändern"}
          </Button>
        )
      }
    >
      <Stack spacing={2}>
        <ErrorAlert error={mutations.find((m) => m.error)?.error} />
        {steps.length === 0 && <Typography color="textSecondary">Noch keine Teilschritte.</Typography>}
        {steps.length > 0 && (
          <div>
            <Typography variant="body2" sx={{ mb: 0.75 }}>
              {task.stepsDone} von {task.stepsTotal} erledigt
            </Typography>
            <Meter value={task.stepsDone} max={task.stepsTotal} label="Fortschritt" />
          </div>
        )}
        {steps.length > 0 && (
          <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 0.5 }}>
            {steps.map((s, i) => (
              <Box component="li" key={s.id} sx={{ borderRadius: "10px", px: 1, py: 0.5, bgcolor: s === next ? "highlight" : undefined }}>
                {arranging && task.canEdit ? (
                  <StepEditor
                    step={s}
                    areaId={task.area.id}
                    number={i + 1}
                    disabled={pending}
                    onSave={(change, onSaved) => save(s, change, onSaved)}
                    onUp={i > 0 ? () => move(i, -1) : undefined}
                    onDown={i < steps.length - 1 ? () => move(i, 1) : undefined}
                    onDelete={() => {
                      if (window.confirm(`Teilschritt „${s.title}“ wirklich entfernen?`)) {
                        start();
                        remove.mutate({ path: { ...path, stepId: s.id } });
                      }
                    }}
                  />
                ) : (
                  <>
                    <FormControlLabel
                      disabled={!s.canCheck || pending}
                      control={<Checkbox checked={s.done} color="secondary" onChange={(e) => save(s, { done: e.target.checked })} />}
                      label={
                        <>
                          <Box component="span" sx={{ overflowWrap: "anywhere", fontWeight: s === next ? 600 : undefined, color: s.done ? "text.secondary" : "text.primary" }}>
                            {s.title}
                          </Box>
                          {s === next && <Chip size="small" variant="outlined" color="warning" label="Als Nächstes" sx={{ ml: 1 }} />}
                          {s.done && (
                            <Typography component="span" variant="body2" color="textSecondary" sx={{ display: "block" }}>
                              erledigt von {s.doneBy?.displayName} am {formatDateTime(s.doneAt)}
                            </Typography>
                          )}
                      </>
                    }
                    sx={{ display: "flex", mr: 0 }}
                  />
                  <StepFacts step={s} status={task.status} />
                  </>
                )}
              </Box>
            ))}
          </Box>
        )}
        {task.canEdit && !isClosed(task.status) && steps.length > 0 && steps.every((s) => s.done) && (
          <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <Typography>Alle Teilschritte sind erledigt.</Typography>
            <Button
              variant="contained"
              loading={finish.isPending}
              disabled={pending}
              onClick={() => {
                start();
                finish.mutate({ path, body: { version, status: "done" } });
              }}
            >
              Aufgabe abschließen
            </Button>
          </Stack>
        )}
        {task.canEdit && (
          <Stack component="form" direction={{ xs: "column", sm: "row" }} spacing={1.5} onSubmit={submit}>
            <TextField size="small" fullWidth label="Neuer Teilschritt" value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 300, readOnly: add.isPending } }} />
            <Button type="submit" variant="outlined" loading={add.isPending} disabled={!title.trim() || pending}>
              Hinzufügen
            </Button>
          </Stack>
        )}
      </Stack>
    </Panel>
  );
}

function StepFacts({ step: { office, responsible, deputy, dueDate, done }, status }: { step: TaskStep; status: TaskStatus }) {
  const who = (office || responsible || deputy) && inChargeLabel({ office, officeInCharge: !!office, responsible, deputy, status });
  if (!who && !dueDate) {
    return null;
  }
  // Indented to the title, and outside the label so that it is not greyed out for who may not tick.
  return (
    <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap", alignItems: "center", pl: "31px", color: "text.secondary", overflowWrap: "anywhere" }}>
      {who && <Typography variant="body2">{who}</Typography>}
      <DueDate task={{ status: done ? "done" : status, dueDate }} />
    </Stack>
  );
}
