import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import type { Task, TaskArea, TaskLabel, TaskLabelRef, TaskOfficeOption, TaskPriority, UserRef } from "../../api/gen";
import { AssigneeSelect } from "./AssigneeSelect";
import { isClosed, priorityLabel } from "./labels";
import { assign, inChargeOf, isSamePerson, type People } from "./people";
import { withFormer } from "./queries";

const NONE = "";

type Size = { size?: "small" };

type AreaProps = Size & { areas: TaskArea[]; areaId: number | undefined; onChange: (area: TaskArea) => void };

export function AreaSelect({ areas, areaId, onChange, size }: AreaProps) {
  return (
    <TextField select fullWidth size={size} label="Bereich" required={!size} value={areaId ?? NONE} onChange={(e) => onChange(areas.find((a) => a.id === Number(e.target.value))!)}>
      {areas.map((a) => (
        <MenuItem key={a.id} value={a.id}>
          {a.active ? a.name : `${a.name} (deaktiviert)`}
        </MenuItem>
      ))}
    </TextField>
  );
}

type PeopleProps = Size & {
  people: People;
  offices: TaskOfficeOption[];
  /** Who has access to the area. */
  persons: UserRef[];
  /** The task as it is saved, whose people stay selectable. */
  task?: Task;
  onChange: (people: People) => void;
};

/** Who is in charge and who stands in. An office brings its own deputy. */
export function PeopleFields({ people, offices, persons, task, onChange, size }: PeopleProps) {
  const inCharge = inChargeOf(people);
  const office = inCharge?.kind === "office" ? offices.find((o) => o.id === inCharge.id) : undefined;
  const withoutAccess = [office?.holder, office?.deputy].filter((p): p is UserRef => !!p && !persons.some((a) => a.id === p.id));
  const standIn = office && (office.deputy ?? (people.deputyId === task?.deputy?.id ? task?.deputy : undefined));
  // Older tasks carry both, and then the person counts.
  const ignored = people.responsibleId !== undefined ? offices.find((o) => o.id === people.officeId) : undefined;
  const responsible = persons.find((p) => p.id === people.responsibleId) ?? task?.responsible;
  const samePerson = isSamePerson(people);
  const former = task?.officeInCharge ? undefined : task;
  // Who holds the office today need not be who took care of a finished task.
  const closed = !!task && isClosed(task.status);

  return (
    <>
      <AssigneeSelect
        size={size}
        label="Zuständig"
        value={inCharge}
        offices={offices}
        people={withFormer(persons, former?.responsible)}
        none="niemand"
        onChange={(chosen) => onChange(assign(people, chosen, offices))}
        helperText={office && !closed && `Zurzeit ${office.holder?.displayName ?? "unbesetzt"}${standIn ? `, Vertretung ${standIn.displayName}` : ""}. Nach einem Amtswechsel ist es, wer das Amt dann hat.`}
      />
      {!office && (
        <TextField
          select
          fullWidth
          size={size}
          label="Vertretung"
          value={people.deputyId ?? NONE}
          error={samePerson}
          helperText={samePerson ? "Bitte eine andere Person als die zuständige wählen." : undefined}
          onChange={(e) => onChange({ ...people, deputyId: e.target.value === NONE ? undefined : Number(e.target.value) })}
          slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
        >
          <MenuItem value={NONE}>niemand</MenuItem>
          {withFormer(persons, former?.deputy).map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {p.displayName}
            </MenuItem>
          ))}
        </TextField>
      )}
      {ignored && responsible && (
        <Typography variant="body2" color="textSecondary" component="div" sx={{ gridColumn: "1 / -1", overflowWrap: "anywhere" }}>
          Zuständig ist {responsible.displayName}, nicht das Amt {ignored.name}.{" "}
          <Button
            color="inherit"
            size="small"
            onClick={() => onChange(assign(people, { kind: "office", id: ignored.id }, offices))}
            sx={{ p: 0, minWidth: 0, verticalAlign: "baseline", textDecoration: "underline", color: "text.primary" }}
          >
            Auf das Amt umstellen
          </Button>
        </Typography>
      )}
      {!closed && withoutAccess.length > 0 && (
        <Alert severity="info" sx={{ gridColumn: "1 / -1" }}>
          Ohne Zugang zum Bereich: {withoutAccess.map((p) => p.displayName).join(", ")}. Admins können den Zugang unter „Konten“ geben.
        </Alert>
      )}
    </>
  );
}

export function PrioritySelect({ priority, onChange, size }: Size & { priority: TaskPriority; onChange: (priority: TaskPriority) => void }) {
  return (
    <TextField select fullWidth size={size} label="Priorität" value={priority} onChange={(e) => onChange(e.target.value as TaskPriority)}>
      {Object.entries(priorityLabel).map(([value, label]) => (
        <MenuItem key={value} value={value}>
          {label}
        </MenuItem>
      ))}
    </TextField>
  );
}

type LabelsProps = Size & {
  labels: TaskLabel[];
  /** Those of the task, which stay even if the loaded list is older than the task. */
  own?: TaskLabelRef[];
  labelIds: string[];
  canManage: boolean;
  onChange: (labelIds: string[]) => void;
};

export function LabelsSelect({ labels, own = [], labelIds, canManage, onChange, size }: LabelsProps) {
  const options = [...new Map([...labels, ...own].map((l) => [l.id, l.name]))].map(([id, name]) => ({ id, name }));
  if (options.length === 0 && !canManage) {
    return null;
  }
  return (
    <Autocomplete
      multiple
      disableCloseOnSelect
      size={size}
      options={options}
      getOptionLabel={(l) => l.name}
      getOptionKey={(l) => l.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionDisabled={(l) => labelIds.length >= 20 && !labelIds.includes(l.id)}
      noOptionsText={options.length > 0 ? "Kein passendes Label" : "Noch keine Labels. Anlegen über „Labels verwalten“ auf dem Board."}
      value={options.filter((l) => labelIds.includes(l.id))}
      onChange={(_, chosen) => onChange(chosen.map((l) => l.id))}
      renderInput={(params) => <TextField {...params} label="Labels" />}
    />
  );
}
