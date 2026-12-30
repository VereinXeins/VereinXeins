import CheckBoxOutlinedIcon from "@mui/icons-material/CheckBoxOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { notifyManager, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";

import { deleteTaskStep, type TaskDetail, type TaskStatus, type TaskStep } from "../../api/gen";
import { addTaskStepMutation, orderTaskStepsMutation, updateTaskStepMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Meter } from "../../shared/Meter";
import { loadTask, Overtaken, same, useInTurn, useStatusChange, useTaskChange } from "./changes";
import { DueDate } from "./DueDate";
import { inChargeLabel, isClosed } from "./labels";
import { Section } from "./Section";
import { useTaskSpace } from "./space";
import { StepEditor } from "./StepEditor";
import { stepBody, stepParts, type StepChange } from "./steps";

export function StepsPanel({ detail: { task, steps } }: { detail: TaskDetail }) {
  const { tenantId = "" } = useTaskSpace();
  const path = { tenantId, taskId: task.id };
  const queryClient = useQueryClient();
  // Each of several quick changes can fail, and a later success must not hide that.
  const [failed, setFailed] = useState<unknown>();
  const add = useTaskChange(task.id, addTaskStepMutation(), ({ title }: { title: string }) => ({ title }), setFailed);
  const update = useTaskChange(task.id, updateTaskStepMutation(), stepBody, setFailed);
  const order = useTaskChange(
    task.id,
    orderTaskStepsMutation(),
    ({ shown, stepIds }: { shown: string[]; stepIds: string[] }, now) => {
      if (!same(now.steps.map((s) => s.id), shown)) {
        throw new Overtaken(now);
      }
      return { stepIds };
    },
    setFailed,
  );
  const remove = useMutation({
    ...useInTurn(task.id, setFailed),
    // The request carries no version, so the look at the step comes first.
    mutationFn: async ({ step }: { path: typeof path; step: TaskStep }) => {
      const now = await loadTask(queryClient, path);
      const current = now.steps.find((s) => s.id === step.id);
      if (current && !same([stepParts(current), current.done], [stepParts(step), step.done])) {
        throw new Overtaken(now);
      }
      const { data } = await deleteTaskStep({ path: { ...path, stepId: step.id }, throwOnError: true });
      return data;
    },
  });
  const finish = useStatusChange(task, setFailed);
  const pending = [add, update, order, remove, finish].some((m) => m.isPending);
  const [arranging, setArranging] = useState(false);
  const [title, setTitle] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // The boxes whose change is on its way. They show it at once, or a quick second click would repeat the first one.
  // Disabling them meanwhile would lose the focus.
  const [ticks, setTicks] = useState<Record<string, { done: boolean } | undefined>>({});
  const isDone = (step: TaskStep) => (ticks[step.id] ?? step).done;
  const next = isClosed(task.status) ? undefined : steps.find((s) => !isDone(s));

  // An error of an earlier attempt must not stay next to a later success.
  const start = () => !pending && setFailed(undefined);
  const save = (from: TaskStep, change: StepChange["change"]) => {
    start();
    return update.mutateAsync({ path: { ...path, stepId: from.id }, from, change });
  };
  const tick = (step: TaskStep, done: boolean) => {
    const mine = { done };
    setTicks((all) => ({ ...all, [step.id]: mine }));
    // Behind the message about the new state, or the old one would flash up in between.
    const settle = () => notifyManager.schedule(() => setTicks((all) => (all[step.id] === mine ? { ...all, [step.id]: undefined } : all)));
    save(step, { done }).then(settle, settle);
  };
  const move = (index: number, by: 1 | -1) => {
    start();
    const shown = steps.map((s) => s.id);
    const stepIds = shown.toSpliced(index, 1).toSpliced(index + by, 0, shown[index]!);
    order.mutate({ path, shown, stepIds });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || add.isPending || !task.canEdit) {
      return;
    }
    start();
    add.mutate(
      { path, title },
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
      <Stack spacing={2} data-unsaved={pending || failed ? "Teilschritte" : undefined}>
        <ErrorAlert error={failed} />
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
                <StepEditor
                  step={s}
                  areaId={task.area.id}
                  number={i + 1}
                  arranging={arranging}
                  canEdit={task.canEdit}
                  disabled={pending}
                  onSave={(change) => save(s, change)}
                  onUp={i > 0 ? () => move(i, -1) : undefined}
                  onDown={i < steps.length - 1 ? () => move(i, 1) : undefined}
                  onDelete={() => {
                    if (window.confirm(`Teilschritt „${s.title}“ wirklich entfernen?`)) {
                      start();
                      remove.mutate({ path, step: s });
                    }
                  }}
                >
                  <FormControlLabel
                    disabled={!s.canCheck}
                    control={<Checkbox checked={isDone(s)} color="secondary" onChange={(e) => tick(s, e.target.checked)} />}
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
                </StepEditor>
              </Box>
            ))}
          </Box>
        )}
        {task.canEdit && !isClosed(task.status) && steps.length > 0 && steps.every((s) => s.done) && (
          <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <Typography>Alle Teilschritte sind erledigt.</Typography>
            <Button
              {...finish.pressed}
              variant="contained"
              loading={finish.isPending}
              disabled={pending}
              onClick={() => {
                start();
                finish.choose("done");
              }}
            >
              Aufgabe abschließen
            </Button>
          </Stack>
        )}
        {(task.canEdit || title.trim()) && (
          <Stack component="form" direction="row" spacing={1.5} onSubmit={submit} data-unsaved={title.trim() ? "Neuer Teilschritt" : undefined}>
            <TextField size="small" fullWidth label="Neuer Teilschritt" inputRef={field} value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 300, readOnly: add.isPending || !task.canEdit } }} />
            {title.trim() && task.canEdit && (
              <Button type="submit" variant="contained" loading={add.isPending} sx={{ flexShrink: 0 }}>
                Hinzufügen
              </Button>
            )}
            {!task.canEdit && (
              <Button color="inherit" onClick={() => setTitle("")} sx={{ flexShrink: 0 }}>
                Verwerfen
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
