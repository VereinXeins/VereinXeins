import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { TaskDetail, TaskStep } from "../../api/gen";
import { addTaskStepMutation, deleteTaskStepMutation, orderTaskStepsMutation, updateTaskStepMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Meter } from "../../shared/Meter";
import { Panel } from "../../shared/Panel";
import { isClosed } from "./labels";
import { useTaskUpdates } from "./queries";

export function StepsPanel({ detail: { task, steps } }: { detail: TaskDetail }) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, taskId: task.id };
  const { version } = task;
  const updates = useTaskUpdates();
  const add = useMutation({ ...addTaskStepMutation(), ...updates });
  const update = useMutation({ ...updateTaskStepMutation(), ...updates });
  const order = useMutation({ ...orderTaskStepsMutation(), ...updates });
  const remove = useMutation({ ...deleteTaskStepMutation(), ...updates });
  const mutations = [add, update, order, remove];
  const pending = mutations.some((m) => m.isPending);
  const [arranging, setArranging] = useState(false);
  const [title, setTitle] = useState("");
  const next = isClosed(task.status) ? undefined : steps.find((s) => !s.done);

  // An error of an earlier attempt must not stay next to a later success.
  const start = () => mutations.forEach((m) => m.reset());
  const save = (step: TaskStep, change: Partial<Pick<TaskStep, "title" | "done">>, onSuccess?: () => void) => {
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
                    number={i + 1}
                    disabled={pending}
                    onRename={(renamed, onSaved) => save(s, { title: renamed }, onSaved)}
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
                  <FormControlLabel
                    disabled={!task.canEdit || pending}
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
                )}
              </Box>
            ))}
          </Box>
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

type StepEditorProps = {
  step: TaskStep;
  number: number;
  disabled: boolean;
  onRename: (title: string, onSaved: () => void) => void;
  onUp?: () => void;
  onDown?: () => void;
  onDelete: () => void;
};

function StepEditor({ step, number, disabled, onRename, onUp, onDown, onDelete }: StepEditorProps) {
  // Remembers the title the edit started from, so a rename by someone else in the meantime is not overwritten unnoticed.
  const [draft, setDraft] = useState<{ title: string; from: string }>();
  const title = draft?.title ?? step.title;
  const changed = title.trim() !== step.title && !!title.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed) {
      onRename(title, () => setDraft(undefined));
    }
  };
  return (
    <Stack component="form" direction="row" onSubmit={submit} sx={{ flexWrap: "wrap", alignItems: "center", gap: 0.5, py: 0.5 }}>
      <TextField
        size="small"
        label={`Teilschritt ${number}`}
        value={title}
        onChange={(e) => setDraft({ title: e.target.value, from: draft?.from ?? step.title })}
        helperText={changed && draft && draft.from !== step.title && `Jetzt gespeichert: „${step.title}“. „Speichern“ ersetzt das.`}
        sx={{ flex: "1 1 220px" }}
        slotProps={{ htmlInput: { maxLength: 300, readOnly: disabled } }}
      />
      {changed && (
        <Button type="submit" disabled={disabled}>
          Speichern
        </Button>
      )}
      <IconButton aria-label={`Teilschritt ${number} nach oben`} disabled={disabled || !onUp} onClick={onUp}>
        <ArrowUpwardIcon />
      </IconButton>
      <IconButton aria-label={`Teilschritt ${number} nach unten`} disabled={disabled || !onDown} onClick={onDown}>
        <ArrowDownwardIcon />
      </IconButton>
      <IconButton aria-label={`Teilschritt ${number} entfernen`} disabled={disabled} onClick={onDelete}>
        <DeleteOutlineOutlinedIcon />
      </IconButton>
    </Stack>
  );
}
