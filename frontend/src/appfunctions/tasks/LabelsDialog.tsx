import CallMergeIcon from "@mui/icons-material/CallMerge";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LabelOutlinedIcon from "@mui/icons-material/LabelOutlined";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { dataWhileAllowed, hasErrorCode } from "../../api/errors";
import type { TaskLabel } from "../../api/gen";
import {
  createTaskLabelMutation,
  deleteTaskLabelMutation,
  listTaskLabelsOptions,
  mergeTaskLabelMutation,
  updateTaskLabelMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useReloadLabels } from "./queries";

// The label as it was when the step was started, so that the version sent belongs to what is shown.
type Step = { kind: "rename" | "merge" | "delete"; label: TaskLabel };

const affected = (tasks = 0) =>
  tasks === 0 ? "Keine Aufgabe trägt es." : `Das betrifft ${tasks === 1 ? "1 Aufgabe" : `${tasks} Aufgaben`} im ganzen Verein.`;

export function LabelsDialog({ onClose }: { onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const query = useQuery(listTaskLabelsOptions({ path: { tenantId } }));
  const labels = dataWhileAllowed(query);
  const reload = useReloadLabels();
  const [name, setName] = useState("");
  const [step, setStep] = useState<Step>();
  const [newName, setNewName] = useState("");
  const [intoId, setIntoId] = useState("");

  const settings = {
    onSuccess: async () => {
      setStep(undefined);
      await reload();
    },
    // Whoever changed or removed the label first wins; the step starts over with what is saved now.
    onError: async (error: unknown) => {
      if (hasErrorCode(error, "outdated") || hasErrorCode(error, "not_found")) {
        setStep(undefined);
      }
      await reload();
    },
  };
  const create = useMutation({
    ...createTaskLabelMutation(),
    ...settings,
    onSuccess: async () => {
      setName("");
      await reload();
    },
  });
  const rename = useMutation({ ...updateTaskLabelMutation(), ...settings });
  const merge = useMutation({ ...mergeTaskLabelMutation(), ...settings });
  const remove = useMutation({ ...deleteTaskLabelMutation(), ...settings });
  const mutations = [create, rename, merge, remove];
  const pending = mutations.some((m) => m.isPending);
  const error = mutations.find((m) => m.error)?.error;

  const clearErrors = () => mutations.forEach((m) => m.reset());
  const start = (kind: Step["kind"], label: TaskLabel) => {
    clearErrors();
    setNewName(label.name);
    setIntoId("");
    setStep({ kind, label });
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !pending) {
      clearErrors();
      create.mutate({ path: { tenantId }, body: { name: name.trim() } });
    }
  };

  const row = (label: TaskLabel) => {
    if (step?.label.id !== label.id) {
      return (
        <Stack direction="row" spacing={0.5} sx={{ width: 1, alignItems: "center" }}>
          <Typography sx={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>{label.name}</Typography>
          <IconButton aria-label={`„${label.name}“ umbenennen`} disabled={pending} onClick={() => start("rename", label)}>
            <EditOutlinedIcon />
          </IconButton>
          {(labels?.length ?? 0) > 1 && (
            <IconButton aria-label={`„${label.name}“ zusammenführen`} disabled={pending} onClick={() => start("merge", label)}>
              <CallMergeIcon />
            </IconButton>
          )}
          <IconButton aria-label={`„${label.name}“ löschen`} disabled={pending} onClick={() => start("delete", label)}>
            <DeleteOutlineIcon />
          </IconButton>
        </Stack>
      );
    }

    const { id, version } = step.label;
    const path = { tenantId, labelId: id };
    const into = labels?.find((l) => l.id === intoId);
    const submit = (e: FormEvent) => {
      e.preventDefault();
      if (pending) {
        return;
      }
      clearErrors();
      if (step.kind === "rename" && newName.trim()) {
        rename.mutate({ path, body: { version, name: newName.trim() } });
      } else if (step.kind === "merge" && into) {
        merge.mutate({ path, body: { version, intoId: into.id } });
      } else if (step.kind === "delete") {
        remove.mutate({ path });
      }
    };

    return (
      <Stack
        component="form"
        onSubmit={submit}
        noValidate
        spacing={1}
        sx={{ width: 1 }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setStep(undefined);
          }
        }}
      >
        {step.kind === "rename" && (
          <TextField size="small" label="Neuer Name" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} />
        )}
        {step.kind === "merge" && (
          <TextField select size="small" label="Zusammenführen in" autoFocus value={into?.id ?? ""} onChange={(e) => setIntoId(e.target.value)}>
            {labels
              ?.filter((l) => l.id !== id)
              .map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.name}
                </MenuItem>
              ))}
          </TextField>
        )}
        {(step.kind === "delete" || into) && (
          <Typography sx={{ overflowWrap: "anywhere" }}>
            {into ? `„${step.label.name}“ in „${into.name}“ überführen?` : `„${step.label.name}“ löschen?`} {affected(step.label.tasks)}
          </Typography>
        )}
        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          <Button onClick={() => setStep(undefined)}>Abbrechen</Button>
          <Button
            type="submit"
            variant="contained"
            autoFocus={step.kind === "delete"}
            loading={rename.isPending || merge.isPending || remove.isPending}
            disabled={(step.kind === "rename" && !newName.trim()) || (step.kind === "merge" && !into)}
          >
            {{ rename: "Speichern", merge: "Überführen", delete: "Löschen" }[step.kind]}
          </Button>
        </Stack>
      </Stack>
    );
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogHeader icon={<LabelOutlinedIcon />} title="Labels" subtitle="Sie gelten im ganzen Verein." />
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <ErrorAlert error={error ?? query.error} />
          <Stack component="form" onSubmit={add} noValidate direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <TextField
              size="small"
              label="Neues Label"
              value={name}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 40 } }}
              sx={{ flexGrow: 1, minWidth: 0 }}
            />
            <Button type="submit" variant="outlined" loading={create.isPending} disabled={!name.trim()}>
              Anlegen
            </Button>
          </Stack>
          {query.isPending && <CircularProgress />}
          {labels?.length === 0 && <Typography color="textSecondary">Noch keine Labels.</Typography>}
          {!!labels?.length && (
            <List disablePadding aria-label="Labels">
              {labels.map((l) => (
                <ListItem key={l.id} disableGutters divider>
                  {row(l)}
                </ListItem>
              ))}
            </List>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Schließen</Button>
      </DialogActions>
    </Dialog>
  );
}
