import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useState, type FormEvent } from "react";

import type { TaskStep, TaskStepAssignment } from "../../api/gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";
import { AssigneeSelect, type Assignee } from "./AssigneeSelect";
import { useAssigneeOptions, withFormer } from "./queries";
import { useTaskSpace } from "./space";

type Props = {
  step: TaskStep;
  areaId: number;
  number: number;
  disabled: boolean;
  onSave: (change: { title: string; assignment: TaskStepAssignment }, onSaved: () => void) => void;
  onUp?: () => void;
  onDown?: () => void;
  onDelete: () => void;
};

// With an office, the person the API names is today's holder and not what is stored.
function stored({ title, office, responsible, dueDate }: TaskStep) {
  const assignee: Assignee = office ? { kind: "office", id: office.id } : responsible && { kind: "person", id: responsible.id };
  return { title, assignee, assigneeName: office?.name ?? responsible?.displayName ?? "wie die Aufgabe", dueDate: dueDate ?? "" };
}

const same = (a: Assignee, b: Assignee) => a?.kind === b?.kind && a?.id === b?.id;

export function StepEditor({ step, areaId, number, disabled, onSave, onUp, onDown, onDelete }: Props) {
  const { isPrivate } = useTaskSpace();
  const { offices, assignees } = useAssigneeOptions(isPrivate ? undefined : areaId);
  const now = stored(step);
  // Only touched fields are kept, next to what they started from, so that changes by others are not overwritten unnoticed.
  const [draft, setDraft] = useState<{ title?: string; assignee?: { value: Assignee }; dueDate?: string; from: ReturnType<typeof stored> }>();
  const edit = (change: Omit<NonNullable<typeof draft>, "from">) => setDraft((d) => ({ ...d, ...change, from: d?.from ?? now }));
  const title = draft?.title ?? now.title;
  const assignee = draft?.assignee ? draft.assignee.value : now.assignee;
  const dueDate = draft?.dueDate ?? now.dueDate;
  const changed = !!title.trim() && (title.trim() !== now.title || !same(assignee, now.assignee) || dueDate !== now.dueDate);
  const replaces = (overtaken: boolean, saved: string) => (overtaken ? `Jetzt gespeichert: ${saved}. „Speichern“ ersetzt das.` : undefined);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed && !disabled) {
      const who = assignee && (assignee.kind === "office" ? { officeId: assignee.id } : { responsibleId: assignee.id });
      onSave({ title, assignment: { ...who, dueDate: dueDate || undefined } }, () => setDraft(undefined));
    }
  };

  return (
    <Stack component="form" spacing={1.5} onSubmit={submit} data-unsaved={changed ? `Teilschritt ${number}` : undefined} sx={{ py: 1 }}>
      <ErrorAlert error={offices.error ?? assignees.error} />
      <TextField
        size="small"
        fullWidth
        label={`Teilschritt ${number}`}
        value={title}
        onChange={(e) => edit({ title: e.target.value })}
        helperText={replaces(draft?.title !== undefined && title.trim() !== now.title && draft.from.title !== now.title, `„${now.title}“`)}
        slotProps={{ htmlInput: { maxLength: 300, readOnly: disabled } }}
      />
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: "flex-start" }}>
        {offices.data && assignees.data && (
          <AssigneeSelect
            size="small"
            label="Zuständig"
            value={assignee}
            offices={offices.data}
            people={withFormer(assignees.data, step.office ? undefined : step.responsible)}
            none="wie die Aufgabe"
            onChange={(value) => edit({ assignee: { value } })}
            helperText={replaces(!!draft?.assignee && !same(assignee, now.assignee) && !same(draft.from.assignee, now.assignee), now.assigneeName)}
          />
        )}
        <TextField
          size="small"
          fullWidth
          type="date"
          label="Fällig am"
          value={dueDate}
          onChange={(e) => edit({ dueDate: e.target.value })}
          helperText={replaces(draft?.dueDate !== undefined && dueDate !== now.dueDate && draft.from.dueDate !== now.dueDate, now.dueDate ? formatDate(now.dueDate) : "ohne Frist")}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { readOnly: disabled } }}
        />
      </Stack>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", justifyContent: "flex-end" }}>
        {changed && (
          <Button type="submit" disabled={disabled}>
            Speichern
          </Button>
        )}
        {/* Disabled while saving, the arrows would lose the focus. */}
        <IconButton aria-label={`Teilschritt ${number} nach oben`} disabled={!onUp} aria-disabled={disabled} onClick={disabled ? undefined : onUp}>
          <ArrowUpwardIcon />
        </IconButton>
        <IconButton aria-label={`Teilschritt ${number} nach unten`} disabled={!onDown} aria-disabled={disabled} onClick={disabled ? undefined : onDown}>
          <ArrowDownwardIcon />
        </IconButton>
        <IconButton aria-label={`Teilschritt ${number} entfernen`} disabled={disabled} onClick={onDelete}>
          <DeleteOutlineOutlinedIcon />
        </IconButton>
      </Stack>
    </Stack>
  );
}
