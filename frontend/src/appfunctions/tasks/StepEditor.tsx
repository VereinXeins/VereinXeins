import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { notifyManager } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";

import type { TaskStep } from "../../api/gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";
import { AssigneeSelect } from "./AssigneeSelect";
import { same } from "./changes";
import { DueInput } from "./DueInput";
import { useAssigneeOptions, withFormer } from "./queries";
import { useTaskSpace } from "./space";
import { stepParts, type StepParts } from "./steps";

type Props = {
  step: TaskStep;
  areaId: number;
  number: number;
  /** All steps are being edited. */
  arranging: boolean;
  canEdit: boolean;
  disabled: boolean;
  onSave: (change: Partial<StepParts>) => Promise<unknown>;
  onUp?: () => void;
  onDown?: () => void;
  onDelete: () => void;
  /** The step while it is not edited. */
  children: ReactNode;
};

export function StepEditor({ step, areaId, number, arranging, canEdit, disabled, onSave, onUp, onDown, onDelete, children }: Props) {
  const { isPrivate } = useTaskSpace();
  const now = stepParts(step);
  // Only touched fields are kept, next to what they started from, so that changes by others are not overwritten unnoticed.
  const [draft, setDraft] = useState<{ parts: Partial<StepParts>; from: StepParts }>();
  const edit = (parts: Partial<StepParts>) => setDraft((d) => ({ parts: { ...d?.parts, ...parts }, from: d?.from ?? now }));
  // A half-typed date has no value and would get lost unnoticed.
  const [incomplete, setIncomplete] = useState(false);
  const [discarded, setDiscarded] = useState(0);
  const { title, assignee, dueDate } = { ...now, ...draft?.parts };
  const touched = { title: title.trim() !== now.title, assignee: !same(assignee, now.assignee), dueDate: dueDate !== now.dueDate };
  const changed = incomplete || Object.values(touched).some(Boolean);
  const editing = arranging && canEdit;
  // An input that is not saved stays, even after the button "Fertig" or without the right to edit.
  const open = editing || changed;
  const readOnly = disabled || !canEdit;
  const { offices, assignees } = useAssigneeOptions(isPrivate || !open ? undefined : areaId);
  const assigneeName = step.office?.name ?? step.responsible?.displayName ?? "wie die Aufgabe";
  const replaces = (part: keyof StepParts, saved: string) => (canEdit && touched[part] && draft && !same(draft.from[part], now[part]) ? `Jetzt gespeichert: ${saved}. „Speichern“ ersetzt das.` : undefined);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim() && changed && !incomplete && !readOnly) {
      const change = { ...(touched.title && { title: title.trim() }), ...(touched.assignee && { assignee }), ...(touched.dueDate && { dueDate }) };
      // Behind the message about the new state, or the old one would flash up in between. The panel shows why it failed.
      onSave(change).then(
        () => notifyManager.schedule(() => setDraft(undefined)),
        () => {},
      );
    }
  };

  const discard = () => {
    setDraft(undefined);
    setIncomplete(false);
    setDiscarded(discarded + 1);
  };

  if (!open) {
    return children;
  }
  return (
    <Stack component="form" spacing={1.5} onSubmit={submit} data-unsaved={changed ? `Teilschritt ${number}` : undefined} sx={{ py: 1 }}>
      <ErrorAlert error={canEdit && (offices.error ?? assignees.error)} />
      <TextField
        size="small"
        fullWidth
        label={`Teilschritt ${number}`}
        value={title}
        onChange={(e) => edit({ title: e.target.value })}
        helperText={replaces("title", `„${now.title}“`)}
        slotProps={{ htmlInput: { maxLength: 300, readOnly } }}
      />
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: "flex-start" }}>
        {offices.data && assignees.data && (
          <AssigneeSelect
            size="small"
            readOnly={readOnly}
            label="Zuständig"
            value={assignee}
            offices={offices.data}
            people={withFormer(assignees.data, step.office ? undefined : step.responsible)}
            none="wie die Aufgabe"
            onChange={(value) => edit({ assignee: value })}
            helperText={replaces("assignee", assigneeName)}
          />
        )}
        <DueInput
          // Only a new input is rid of a half-typed date.
          key={discarded}
          size="small"
          incomplete={incomplete}
          readOnly={readOnly}
          value={dueDate}
          onChange={(e) => {
            setIncomplete(false);
            edit({ dueDate: e.target.value });
          }}
          onBlur={(e) => setIncomplete(!(e.target as HTMLInputElement).validity.valid)}
          helperText={replaces("dueDate", now.dueDate ? formatDate(now.dueDate) : "ohne Frist")}
        />
      </Stack>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", justifyContent: "flex-end" }}>
        {changed && (
          <>
            {canEdit && (
              <Button type="submit" disabled={disabled || !title.trim()}>
                Speichern
              </Button>
            )}
            <Button color="inherit" disabled={disabled} onClick={discard}>
              Verwerfen
            </Button>
          </>
        )}
        {editing && (
          <>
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
          </>
        )}
      </Stack>
    </Stack>
  );
}
