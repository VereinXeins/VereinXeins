import ListSubheader from "@mui/material/ListSubheader";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";

import type { TaskOfficeOption, UserRef } from "../../api/gen";

export type Assignee = { kind: "office" | "person"; id: number } | undefined;

type Props = {
  label: string;
  value: Assignee;
  offices: TaskOfficeOption[];
  people: UserRef[];
  none: string;
  onChange: (value: Assignee) => void;
  helperText?: string | false;
  size?: "small";
  readOnly?: boolean;
};

const NONE = "";
const key = ({ kind, id }: NonNullable<Assignee>) => `${kind}:${id}`;

function parse(value: string): Assignee {
  const [kind, id] = value.split(":");
  return value === NONE ? undefined : { kind: kind as "office" | "person", id: Number(id) };
}

export function AssigneeSelect({ label, value, offices, people, none, onChange, helperText, size, readOnly }: Props) {
  // Select only takes its items as direct children, so each group is a flat list behind its heading.
  const group = (heading: string, kind: "office" | "person", entries: { id: number; name: string }[]) =>
    entries.length > 0 && [
      <ListSubheader key={heading}>{heading}</ListSubheader>,
      ...entries.map(({ id, name }) => (
        <MenuItem key={key({ kind, id })} value={key({ kind, id })}>
          {name}
        </MenuItem>
      )),
    ];
  return (
    <TextField
      select
      fullWidth
      size={size}
      label={label}
      value={value ? key(value) : NONE}
      helperText={helperText}
      onChange={(e) => onChange(parse(e.target.value))}
      slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true, readOnly } }}
    >
      <MenuItem value={NONE}>{none}</MenuItem>
      {group("Ämter", "office", offices.map((o) => ({ id: o.id, name: o.holder || o.deputy ? o.name : `${o.name} (unbesetzt)` })))}
      {group("Personen", "person", people.map((p) => ({ id: p.id, name: p.displayName })))}
    </TextField>
  );
}
