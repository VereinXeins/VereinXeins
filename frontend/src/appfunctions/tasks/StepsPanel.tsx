import CheckBoxOutlinedIcon from "@mui/icons-material/CheckBoxOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useMutationState } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";

import type { TaskDetail, TaskStatus, TaskStep, UpdateTaskStepRequest } from "../../api/gen";
import { addTaskStepMutation, deleteTaskStepMutation, orderTaskStepsMutation, updateTaskStatusMutation, updateTaskStepMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Meter } from "../../shared/Meter";
import { changesOf, useInTurn, useTaskChange } from "./changes";
import { DueDate } from "./DueDate";
import { inChargeLabel, isClosed } from "./labels";
import { Section } from "./Section";
import { useTaskSpace } from "./space";
import { StepEditor } from "./StepEditor";

type Tick = { path: { stepId?: string }; body: { done?: boolean } };

export function StepsPanel({ detail: { task, steps } }: { detail: TaskDetail }) {
  const { tenantId = "" } = useTaskSpace();
  const path = { tenantId, taskId: task.id };
  const saved = (detail: TaskDetail) => detail.steps;
  const add = useTaskChange(task.id, addTaskStepMutation(), saved);
  const update = useTaskChange(task.id, updateTaskStepMutation(), saved);
  const order = useTaskChange(task.id, orderTaskStepsMutation(), saved);
  const remove = useMutation({ ...deleteTaskStepMutation(), ...useInTurn(task.id) });
  const finish = useTaskChange(task.id, updateTaskStatusMutation(), (detail) => [detail.task.status, detail.steps]);
  const mutations = [add, update, order, remove, finish];
  const pending = mutations.some((m) => m.isPending);
  const [arranging, setArranging] = useState(false);
  const [title, setTitle] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // Several boxes can be on their way at once. Disabling them meanwhile would lose the focus.
  const ticks = useMutationState({ filters: { ...changesOf(task.id), status: "pending" }, select: (m) => m.state.variables as Partial<Tick> | undefined });
  const isDone = (step: TaskStep) => ticks.findLast((t) => t?.path?.stepId === step.id && t.body)?.body?.done ?? step.done;
  const next = isClosed(task.status) ? undefined : steps.find((s) => !isDone(s));

  // An error of an earlier attempt must not stay next to a later success.
  const start = () => mutations.forEach((m) => m.isError && m.reset());
  // A request without assignment keeps the person and due date of the step.
  const save = (step: TaskStep, change: Partial<Pick<UpdateTaskStepRequest, "title" | "done" | "assignment">>, onSuccess?: () => void) => {
    start();
    update.mutate({ path: { ...path, stepId: step.id }, body: { title: step.title, done: step.done, ...change } }, { onSuccess });
  };
  const move = (index: number, by: 1 | -1) => {
    start();
    const ids = steps.map((s) => s.id);
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    order.mutate({ path, body: { stepIds: ids } });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || add.isPending) {
      return;
    }
    start();
    add.mutate(
      { path, body: { title } },
      {
        onSuccess: () => {
          setTitle("");
          // For the next one.
          field.current?.focus();
        },
      },
    );
  };

  return (
    <Section
      icon={<CheckBoxOutlinedIcon />}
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
        {steps.length === 0 && !task.canEdit && <Typography color="textSecondary">Noch keine Teilschritte.</Typography>}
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
                      disabled={!s.canCheck}
                      control={<Checkbox checked={isDone(s)} color="secondary" onChange={(e) => save(s, { done: e.target.checked })} />}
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
                finish.mutate({ path, body: { status: "done" } });
              }}
            >
              Aufgabe abschließen
            </Button>
          </Stack>
        )}
        {task.canEdit && (
          <Stack component="form" direction="row" spacing={1.5} onSubmit={submit} data-unsaved={title.trim() ? "Neuer Teilschritt" : undefined}>
            <TextField size="small" fullWidth label="Neuer Teilschritt" inputRef={field} value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 300, readOnly: add.isPending } }} />
            {title.trim() && (
              <Button type="submit" variant="contained" loading={add.isPending} sx={{ flexShrink: 0 }}>
                Hinzufügen
              </Button>
            )}
          </Stack>
        )}
      </Stack>
    </Section>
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
