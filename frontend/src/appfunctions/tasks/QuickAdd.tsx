import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState, type FormEvent } from "react";

import type { Area, NewTaskStatus, Task, TaskInput } from "../../api/gen";
import { useMe } from "../../features/auth/session";
import { useTaskSpace } from "./space";
import { useColumns } from "./useColumns";
import type { Draft } from "./useQuickAdd";

type Props = {
  status: NewTaskStatus;
  /** Those that can take new tasks. */
  areas: Area[];
  /** The area of the filter. */
  areaId?: number;
  isShown: (task: Task) => boolean;
  draft: Draft;
  onEdit: (change: Draft) => void;
  onAdd: (task: TaskInput) => void;
};

/** Its board shows why a task was not created, because this form can be gone by then. */
export function QuickAdd({ status, areas, areaId: filtered, isShown, draft, onEdit, onAdd }: Props) {
  const me = useMe();
  const { isPrivate } = useTaskSpace();
  const { names } = useColumns();
  const { open, title = "", areaId: chosenArea, pending = false, created } = draft;
  const [incomplete, setIncomplete] = useState(false);
  // Only opening and closing move the focus, not coming back to the column.
  const [used, setUsed] = useState(false);
  const toggle = (change: Draft) => {
    setUsed(true);
    onEdit(change);
  };
  const given = areas.length === 1 ? areas[0]?.id : areas.find((a) => a.id === filtered)?.id;
  const areaId = given ?? chosenArea;
  const missingArea = !isPrivate && areaId === undefined;

  if (!open) {
    return (
      <Box sx={{ p: 0.5, pt: 0 }}>
        <Button
          fullWidth
          color="inherit"
          startIcon={<AddIcon />}
          aria-label={`Aufgabe hinzufügen in „${names[status]}“`}
          autoFocus={used}
          onClick={() => toggle({ open: true })}
          sx={{ justifyContent: "flex-start", px: 1.25, color: "text.secondary", fontWeight: 500 }}
        >
          Aufgabe hinzufügen
        </Button>
      </Box>
    );
  }

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setIncomplete(missingArea);
    if (title.trim() && !missingArea && !pending) {
      onAdd({ title, description: "", areaId, responsibleId: isPrivate || status === "idea" ? undefined : me.user.id, priority: "normal" });
    }
  };
  const close = () => toggle({ open: false, created: undefined, error: undefined });

  return (
    <Stack component="form" spacing={1} noValidate onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && close()} sx={{ p: 1, pt: 0 }}>
      <TextField
        size="small"
        multiline
        minRows={2}
        placeholder="Was ist zu tun?"
        autoFocus={used}
        value={title}
        // Wraps like the title on the card, but stays one line.
        onChange={(e) => onEdit({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        slotProps={{ htmlInput: { "aria-label": "Was ist zu tun?", maxLength: 300, readOnly: pending } }}
      />
      {!isPrivate && given === undefined && (
        <TextField
          select
          size="small"
          label="Bereich"
          value={chosenArea ?? ""}
          onChange={(e) => onEdit({ areaId: Number(e.target.value) })}
          error={incomplete && missingArea}
          helperText={incomplete && missingArea && "Bitte wähle einen Bereich."}
          slotProps={{ formHelperText: { role: "alert" } }}
        >
          {areas.map((a) => (
            <MenuItem key={a.id} value={a.id}>
              {a.name}
            </MenuItem>
          ))}
        </TextField>
      )}
      <Typography role="status" variant="body2" sx={{ overflowWrap: "anywhere", "&&:empty": { mt: 0 } }}>
        {created && `„${created.title}“ ist angelegt${isShown(created) ? "." : ", passt aber nicht zu deinen Filtern."}`}
      </Typography>
      <Stack direction="row" spacing={0.5}>
        <Button type="submit" variant="contained" loading={pending} disabled={!title.trim()}>
          Hinzufügen
        </Button>
        <IconButton aria-label="Schließen" onClick={close}>
          <CloseIcon />
        </IconButton>
      </Stack>
    </Stack>
  );
}
