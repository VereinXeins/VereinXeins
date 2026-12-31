import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState, type FormEvent } from "react";

import type { TaskPriority } from "../../api/gen";
import { listAreasOptions, listTaskLabelsOptions, listTaskLabelsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { useMe } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { cardLink } from "./cardLink";
import { DueInput } from "./DueInput";
import { isSamePerson, offered, type People } from "./people";
import { useAssigneeOptions, useCreateTask } from "./queries";
import { useTaskSpace } from "./space";
import { AreaSelect, LabelsSelect, PeopleFields, PrioritySelect } from "./TaskFields";
import { mayLeave } from "./unsaved";

/** Creates a task. It is changed in its window. */
export function TaskDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const { tenantId = "", isPrivate, canManageLabels } = useTaskSpace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [chosenArea, setChosenArea] = useState<number>();
  const [wanted, setWanted] = useState<People>({ responsibleId: me.user.id });
  const [dueDate, setDueDate] = useState("");
  const [incomplete, setIncomplete] = useState(false);
  const due = useRef<HTMLInputElement>(null);
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [labelIds, setLabelIds] = useState<string[]>([]);

  const areas = useQuery({ ...listAreasOptions({ path: { tenantId } }), enabled: !isPrivate });
  const areaOptions = areas.data?.filter((a) => a.active) ?? [];
  // Without an area there are no offices and nobody else to choose.
  const areaId = isPrivate ? undefined : (chosenArea ?? (areaOptions.length === 1 ? areaOptions[0]?.id : undefined));
  const { offices, assignees } = useAssigneeOptions(areaId);
  const people = offered(wanted, offices.data ?? [], assignees.data ?? []);
  const labels = useQuery({ ...listTaskLabelsOptions({ path: { tenantId } }), enabled: !!tenantId });
  const chosenLabels = labels.data?.map((l) => l.id).filter((id) => labelIds.includes(id));

  const create = useMutation(
    useCreateTask({
      onError: () => queryClient.invalidateQueries({ queryKey: listTaskLabelsQueryKey({ path: { tenantId } }) }),
      onSuccess: async (created) => {
        onClose();
        await navigate(cardLink(created.tenantId, created.task.id));
      },
    }),
  );
  const ready = !!title.trim() && (isPrivate || (areaId !== undefined && offices.isSuccess && assignees.isSuccess && !isSamePerson(people)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!due.current?.validity.valid) {
      setIncomplete(true);
      due.current?.focus();
    } else if (ready) {
      create.mutate({ title, description, ...(!isPrivate && { areaId, ...people }), dueDate: dueDate || undefined, priority, labelIds: chosenLabels });
    }
  };

  const leave = async () => {
    if (!create.isPending && (await mayLeave())) {
      onClose();
    }
  };

  return (
    <Dialog open onClose={() => void leave()} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<TaskAltOutlinedIcon />} title={isPrivate ? "Private Aufgabe anlegen" : "Aufgabe anlegen"} subtitle={isPrivate ? "Was ist zu tun und bis wann?" : "Was ist zu tun, wer kümmert sich und bis wann?"} />
        <DialogContent inert={create.isPending}>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={create.error ?? areas.error ?? offices.error ?? assignees.error ?? labels.error} />
            <TextField data-unsaved={title.trim() ? "Titel" : undefined} label="Was ist zu tun?" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} />
            {!isPrivate && <AreaSelect areas={areaOptions} areaId={areas.data ? areaId : undefined} onChange={(area) => setChosenArea(area.id)} />}
            <DueInput
              data-unsaved={dueDate || incomplete ? "Frist" : undefined}
              inputRef={due}
              value={dueDate}
              incomplete={incomplete}
              onChange={(e) => {
                setDueDate(e.target.value);
                setIncomplete(false);
              }}
              onBlur={(e) => setIncomplete(!(e.target as HTMLInputElement).validity.valid)}
            />
            {!isPrivate && <PeopleFields people={people} offices={offices.data ?? []} persons={assignees.data ?? []} onChange={setWanted} />}
            <PrioritySelect priority={priority} onChange={setPriority} />
            {labels.data && <LabelsSelect labels={labels.data} labelIds={labelIds} canManage={canManageLabels} onChange={setLabelIds} />}
            <TextField
              data-unsaved={description.trim() ? "Beschreibung" : undefined}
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
          <Button disabled={create.isPending} onClick={onClose}>
            Abbrechen
          </Button>
          <Button type="submit" variant="contained" loading={create.isPending} disabled={!ready}>
            Anlegen
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
