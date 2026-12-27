import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import type { TaskDetail, TaskPriority, UserRef } from "../../api/gen";
import {
  createTaskMutation,
  getTaskOptions,
  listAreasOptions,
  listOfficesOptions,
  listTaskAssigneesOptions,
  updateTaskMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { priorityLabel } from "./labels";
import { useTaskUpdates } from "./queries";

const NONE = "";

const versioned = (detail: TaskDetail) => ({ ...detail, version: detail.task.version });

export function TaskDialog({ detail: current, onClose }: { detail?: TaskDetail; onClose: () => void }) {
  // The version sent has to belong to the values the form started with, not to what a refetch has loaded since.
  const [detail] = useState(current);
  const me = useMe();
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const task = detail?.task;

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(detail?.description ?? "");
  const [chosenArea, setChosenArea] = useState<number | undefined>(task?.area.id);
  const [chosenOffice, setChosenOffice] = useState<number | undefined>(task?.office?.id);
  const [chosenResponsible, setChosenResponsible] = useState<number | undefined>(task ? task.responsible?.id : me.user.id);
  const [chosenDeputy, setChosenDeputy] = useState<number | undefined>(task?.deputy?.id);
  // An office only suggests people as long as nobody was chosen by hand.
  const [peopleChosen, setPeopleChosen] = useState(!!(task?.responsible || task?.deputy));
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "normal");

  const areas = useQuery(listAreasOptions({ path: { tenantId } }));
  const areaOptions = areas.data?.filter((a) => a.active || a.id === task?.area.id) ?? [];
  const areaId = chosenArea ?? (areaOptions.length === 1 ? areaOptions[0]?.id : undefined);
  const offices = useQuery({ ...listOfficesOptions({ path: { tenantId, areaId: areaId ?? 0 } }), enabled: areaId !== undefined });
  const assignees = useQuery({ ...listTaskAssigneesOptions({ path: { tenantId }, query: { areaId: areaId ?? 0 } }), enabled: areaId !== undefined });

  // Whoever was already chosen stays selectable without access, so that other fields can still be edited.
  const selectable = (before: UserRef | undefined): UserRef[] => {
    const people = assignees.data ?? [];
    const former = before && areaId === task?.area.id && !people.some((p) => p.id === before.id);
    return former ? [...people, { id: before.id, displayName: `${before.displayName} (kein Zugang mehr)` }] : people;
  };
  const responsibleOptions = selectable(task?.responsible);
  const deputyOptions = selectable(task?.deputy);
  const available = (id: number | undefined, list: { id: number }[] | undefined) => (list?.some((entry) => entry.id === id) ? id : undefined);
  const officeId = available(chosenOffice, offices.data);
  const responsibleId = assignees.data && available(chosenResponsible, responsibleOptions);
  const deputyId = assignees.data && available(chosenDeputy, deputyOptions);
  const samePerson = responsibleId !== undefined && responsibleId === deputyId;

  const office = offices.data?.find((o) => o.id === officeId);
  const withoutAccess = [office?.holder, office?.deputy].filter((p): p is UserRef => !!p && !!assignees.data && !assignees.data.some((a) => a.id === p.id));

  const chooseOffice = (id: number | undefined) => {
    setChosenOffice(id);
    const chosen = offices.data?.find((o) => o.id === id);
    if (!chosen || peopleChosen) {
      return;
    }
    const responsible = available(chosen.holder?.id, assignees.data) ?? responsibleId;
    const deputy = available(chosen.deputy?.id, assignees.data);
    setChosenResponsible(responsible);
    setChosenDeputy(deputy === responsible ? undefined : deputy);
  };

  const updates = useTaskUpdates();
  const { version, latest, onError } = useEditBase(detail && versioned(detail), async () =>
    task ? versioned(await queryClient.fetchQuery(getTaskOptions({ path: { tenantId, taskId: task.id } }))) : undefined,
  );
  const create = useMutation({
    ...createTaskMutation(),
    onSuccess: async (created) => {
      await updates.onSuccess(created);
      onClose();
      await navigate({ to: `/vereine/${tenantId}/aufgaben/${created.task.id}` });
    },
  });
  const update = useMutation({
    ...updateTaskMutation(),
    onError,
    onSuccess: async (updated) => {
      await updates.onSuccess(updated);
      onClose();
    },
  });
  const mutation = task ? update : create;
  const ready = !!title.trim() && areaId !== undefined && offices.isSuccess && assignees.isSuccess && !samePerson;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) {
      return;
    }
    const body = { title, description, areaId, officeId, responsibleId, deputyId, dueDate: dueDate || undefined, priority };
    if (task) {
      update.mutate({ path: { tenantId, taskId: task.id }, body: { ...body, version } });
    } else {
      create.mutate({ path: { tenantId }, body });
    }
  };

  const optionalSelect = (label: string, value: number | undefined, none: string, options: { id: number; name: string }[], onChange: (id: number | undefined) => void, helperText?: string, error = false) => (
    <TextField
      select
      fullWidth
      label={label}
      value={value ?? NONE}
      disabled={areaId === undefined}
      error={error}
      helperText={helperText}
      onChange={(e) => onChange(e.target.value === NONE ? undefined : Number(e.target.value))}
      slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
    >
      <MenuItem value={NONE}>{none}</MenuItem>
      {options.map((o) => (
        <MenuItem key={o.id} value={o.id}>
          {o.name}
        </MenuItem>
      ))}
    </TextField>
  );
  const personSelect = (label: string, people: UserRef[], value: number | undefined, onChange: (id: number | undefined) => void, helperText?: string, error?: boolean) =>
    optionalSelect(label, value, "niemand", people.map((p) => ({ id: p.id, name: p.displayName })), (id) => {
      setPeopleChosen(true);
      onChange(id);
    }, helperText, error);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<TaskAltOutlinedIcon />} title={task ? "Aufgabe bearbeiten" : "Aufgabe anlegen"} subtitle="Was ist zu tun, wer kümmert sich und bis wann?" />
        <DialogContent inert={mutation.isPending}>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error ?? areas.error ?? offices.error ?? assignees.error} />
            {latest && (
              <LatestState
                fields={{
                  Titel: latest.task.title,
                  Bereich: latest.task.area.name,
                  Amt: latest.task.office?.name,
                  Verantwortlich: latest.task.responsible?.displayName,
                  Vertretung: latest.task.deputy?.displayName,
                  "Fällig am": latest.task.dueDate && formatDate(latest.task.dueDate),
                  Priorität: priorityLabel[latest.task.priority],
                  Beschreibung: latest.description,
                }}
              />
            )}
            <TextField label="Was ist zu tun?" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} />
            <TextField select label="Bereich" required value={areas.data ? (areaId ?? NONE) : NONE} onChange={(e) => setChosenArea(Number(e.target.value))}>
              {areaOptions.map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.active ? a.name : `${a.name} (deaktiviert)`}
                </MenuItem>
              ))}
            </TextField>
            <TextField label="Fällig am" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            {optionalSelect("Amt", officeId, "kein Amt", offices.data ?? [], chooseOffice, "Freiwillig. Schlägt Inhaber und Vertretung des Amts vor.")}
            {withoutAccess.length > 0 && (
              <Alert severity="info">Ohne Zugang zum Bereich und deshalb nicht auswählbar: {withoutAccess.map((p) => p.displayName).join(", ")}. Admins können den Zugang unter „Konten“ geben.</Alert>
            )}
            {personSelect("Verantwortlich", responsibleOptions, responsibleId, setChosenResponsible)}
            {personSelect("Vertretung", deputyOptions, deputyId, setChosenDeputy, samePerson ? "Bitte eine andere Person als die verantwortliche wählen." : undefined, samePerson)}
            <TextField select label="Priorität" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
              {Object.entries(priorityLabel).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Beschreibung"
              placeholder="Details, Hintergrund, Links …"
              multiline
              minRows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 20000 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={!ready}>
            {latest ? "Trotzdem speichern" : task ? "Speichern" : "Anlegen"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
