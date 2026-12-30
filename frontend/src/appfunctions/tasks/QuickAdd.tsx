import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Area, NewTaskStatus, Task } from "../../api/gen";
import { useMe } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useCreateTask } from "./queries";
import { useTaskSpace } from "./space";
import { useColumns } from "./useColumns";

type Props = {
  status: NewTaskStatus;
  /** Those that can take new tasks. */
  areas: Area[];
  /** The area of the filter. */
  areaId?: number;
  isShown: (task: Task) => boolean;
};

export function QuickAdd({ status, areas, areaId: filtered, isShown }: Props) {
  const me = useMe();
  const { isPrivate } = useTaskSpace();
  const { names } = useColumns();
  // Undefined before the first use, so that only closing the form moves the focus to the button.
  const [open, setOpen] = useState<boolean>();
  const [title, setTitle] = useState("");
  const [chosenArea, setChosenArea] = useState<number>();
  const [incomplete, setIncomplete] = useState(false);
  const create = useMutation(useCreateTask({ onSuccess: () => setTitle("") }));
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
          autoFocus={open === false}
          onClick={() => setOpen(true)}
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
    if (title.trim() && !missingArea && !create.isPending) {
      create.mutate({ title, description: "", areaId, responsibleId: isPrivate || status === "idea" ? undefined : me.user.id, priority: "normal", status });
    }
  };
  const close = () => {
    create.reset();
    setOpen(false);
  };

  return (
    <Stack component="form" spacing={1} noValidate onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && close()} sx={{ p: 1, pt: 0 }}>
      <ErrorAlert error={create.error} />
      <TextField
        size="small"
        multiline
        minRows={2}
        placeholder="Was ist zu tun?"
        autoFocus
        value={title}
        // Wraps like the title on the card, but stays one line.
        onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        slotProps={{ htmlInput: { "aria-label": "Was ist zu tun?", maxLength: 300, readOnly: create.isPending } }}
      />
      {!isPrivate && given === undefined && (
        <TextField
          select
          size="small"
          label="Bereich"
          value={chosenArea ?? ""}
          onChange={(e) => setChosenArea(Number(e.target.value))}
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
        {create.data && `„${create.data.task.title}“ ist angelegt${isShown(create.data.task) ? "." : ", passt aber nicht zu deinen Filtern."}`}
      </Typography>
      <Stack direction="row" spacing={0.5}>
        <Button type="submit" variant="contained" loading={create.isPending} disabled={!title.trim()}>
          Hinzufügen
        </Button>
        <IconButton aria-label="Schließen" onClick={close}>
          <CloseIcon />
        </IconButton>
      </Stack>
    </Stack>
  );
}
