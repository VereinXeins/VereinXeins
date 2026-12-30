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
import { AssigneeSelect, type Assignee } from "./AssigneeSelect";
import { inChargeLabel, priorityLabel } from "./labels";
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
  // What the office decides must not be sent back as stored people, or the task would stop following the office.
  const stored = task?.officeInCharge ? undefined : task;
  const initial: Assignee = !task
    ? { kind: "person", id: me.user.id }
    : task.office && task.officeInCharge
      ? { kind: "office", id: task.office.id }
      : stored?.responsible && { kind: "person", id: stored.responsible.id };
  // Left undefined until someone chooses, so that a task with office and person is saved as it was.
  const [choice, setChoice] = useState<{ assignee: Assignee }>();
  const [chosenDeputy, setChosenDeputy] = useState<number | undefined>(stored?.deputy?.id);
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
  const responsibleOptions = selectable(stored?.responsible);
  const deputyOptions = selectable(stored?.deputy);
  const offered = (a: Assignee) => !!a && !!(a.kind === "office" ? offices.data : assignees.data && responsibleOptions)?.some((o) => o.id === a.id);
  const wanted = choice ? choice.assignee : initial;
  const assignee = offered(wanted) ? wanted : undefined;

  const office = assignee?.kind === "office" ? offices.data?.find((o) => o.id === assignee.id) : undefined;
  const withoutAccess = [office?.holder, office?.deputy].filter((p): p is UserRef => !!p && !!assignees.data && !assignees.data.some((a) => a.id === p.id));
  const deputyId = office || !assignees.data ? undefined : deputyOptions.find((p) => p.id === chosenDeputy)?.id;
  const samePerson = assignee?.kind === "person" && assignee.id === deputyId;
  // Older tasks carry both, and then the person counts.
  const pinned = !choice && assignee?.kind === "person" && offices.data?.some((o) => o.id === task?.office?.id) && areaId === task?.area.id ? task?.office : undefined;

  const people = () => {
    if (office) {
      // A deputy stored on an older task fills the gap of an office without one and must not get lost.
      const kept = office.id === task?.office?.id && !office.deputy ? task.deputy?.id : undefined;
      return { officeId: office.id, deputyId: kept };
    }
    return { officeId: pinned?.id, responsibleId: assignee?.id, deputyId };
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
    const body = { title, description, areaId, ...people(), dueDate: dueDate || undefined, priority };
    if (task) {
      update.mutate({ path: { tenantId, taskId: task.id }, body: { ...body, version } });
    } else {
      create.mutate({ path: { tenantId }, body });
    }
  };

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
                  Zuständig: inChargeLabel(latest.task),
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
            <AssigneeSelect
              label="Zuständig"
              value={assignee}
              offices={offices.data ?? []}
              people={assignees.data ? responsibleOptions : []}
              none="niemand"
              onChange={(chosen) => setChoice({ assignee: chosen })}
              helperText={office && "Es gelten Inhaber und Vertretung des Amts, auch nach einem Amtswechsel."}
            />
            {pinned && (
              <Alert severity="info">
                Zuständig ist {task?.responsible?.displayName}, nicht das Amt. Bei einem Amtswechsel bleibt die Aufgabe bei {task?.responsible?.displayName}.
                <Button color="inherit" size="small" onClick={() => setChoice({ assignee: { kind: "office", id: pinned.id } })} sx={{ display: "block", mt: 0.5 }}>
                  Auf das Amt umstellen
                </Button>
              </Alert>
            )}
            {withoutAccess.length > 0 && (
              <Alert severity="info">Ohne Zugang zum Bereich: {withoutAccess.map((p) => p.displayName).join(", ")}. Admins können den Zugang unter „Konten“ geben.</Alert>
            )}
            {!office && (
              <TextField
                select
                fullWidth
                label="Vertretung"
                value={deputyId ?? NONE}
                disabled={areaId === undefined}
                error={samePerson}
                helperText={samePerson ? "Bitte eine andere Person als die zuständige wählen." : undefined}
                onChange={(e) => setChosenDeputy(e.target.value === NONE ? undefined : Number(e.target.value))}
                slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
              >
                <MenuItem value={NONE}>niemand</MenuItem>
                {(assignees.data ? deputyOptions : []).map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.displayName}
                  </MenuItem>
                ))}
              </TextField>
            )}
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
