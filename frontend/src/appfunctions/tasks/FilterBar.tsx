import FilterListIcon from "@mui/icons-material/FilterList";
import FilterListOffIcon from "@mui/icons-material/FilterListOff";
import LabelOutlinedIcon from "@mui/icons-material/LabelOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import type { Theme } from "@mui/material/styles";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useId, useState, type ReactNode } from "react";

import type { Area, Task, TaskLabel, TaskLabelRef } from "../../api/gen";
import { useMe } from "../../features/auth/session";
import { dueFilterLabel, finishedDays, noFilters, statusFilterLabel, type TaskFilters } from "./filters";
import { useColumns } from "./useColumns";

const ANY = "";

type Props = {
  tasks: Task[];
  areas: Area[];
  labels: TaskLabel[];
  filters: TaskFilters;
  onChange: (changed: Record<string, unknown>) => void;
  /** Left out for people who may not manage labels. */
  onLabels?: () => void;
  /** Leaves out what only makes sense among several people. */
  solo?: boolean;
};

export function FilterBar({ tasks, areas, labels, filters, onChange, onLabels, solo = false }: Props) {
  const me = useMe();
  const { names } = useColumns();
  const isList = filters.ansicht === "liste";
  const onlyMine = filters.person === me.user.id;
  const active = [filters.bereich, !onlyMine && filters.person, isList && filters.status, filters.frist, filters.label].filter(Boolean).length;

  const people = new Map([[me.user.id, `${me.user.displayName} (ich)`]]);
  for (const person of tasks.flatMap((t) => [t.responsible, t.deputy])) {
    if (person && !people.has(person.id)) {
      people.set(person.id, person.displayName);
    }
  }
  if (typeof filters.person === "number" && !people.has(filters.person)) {
    people.set(filters.person, "Ausgewählte Person");
  }

  const select = (label: string, name: "bereich" | "person" | "status" | "frist", any: string, options: [string | number, string][]) => (
    <FilterSelect label={label} value={filters[name]} any={any} options={options} onChange={(value) => onChange({ [name]: value })} />
  );

  return (
    <FilterFrame
      active={active}
      // The list offers this where nothing matches.
      onReset={isList ? undefined : () => onChange(noFilters)}
      basis={solo ? 420 : isList ? 760 : 620}
      max={solo ? 640 : 1080}
      after={
        onLabels && (
          <Button color="inherit" startIcon={<LabelOutlinedIcon />} onClick={onLabels} sx={{ height: 40, flexShrink: 0 }}>
            Labels verwalten
          </Button>
        )
      }
      lead={
        <>
          <ToggleButtonGroup exclusive value={isList ? "liste" : "board"} aria-label="Ansicht" onChange={(_, view: string | null) => view && onChange({ ansicht: view })}>
            <ToggleButton value="board">Board</ToggleButton>
            <ToggleButton value="liste">Liste</ToggleButton>
          </ToggleButtonGroup>
          {!solo && (
            <ToggleButton value="mine" selected={onlyMine} onChange={() => onChange({ person: onlyMine ? undefined : me.user.id })}>
              Nur meine
            </ToggleButton>
          )}
        </>
      }
    >
      {!solo && select("Bereich", "bereich", "Alle Bereiche", areas.map((a) => [a.id, a.active ? a.name : `${a.name} (deaktiviert)`]))}
      {!solo && select("Zuständig", "person", "Alle Personen", [["niemand", "Niemand zuständig"], ...people])}
      {isList && select("Status", "status", "Nicht abgeschlossen", Object.entries({ ...names, all: statusFilterLabel.all }))}
      {select("Frist", "frist", "Jede Frist", Object.entries(dueFilterLabel))}
      <LabelSelect labels={labels} value={filters.label} onChange={(label) => onChange({ label })} />
    </FilterFrame>
  );
}

type SelectProps = { label: string; value?: string | number; any: string; options: [string | number, string][]; onChange: (value?: string) => void };

export function FilterSelect({ label, value, any, options, onChange }: SelectProps) {
  return (
    <TextField
      select
      size="small"
      label={label}
      value={options.some(([key]) => key === value) ? value : ANY}
      onChange={(e) => onChange(e.target.value === ANY ? undefined : e.target.value)}
      slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
    >
      <MenuItem value={ANY}>{any}</MenuItem>
      {options.map(([key, text]) => (
        <MenuItem key={key} value={key}>
          {text}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function LabelSelect({ labels, value = [], onChange }: { labels: TaskLabelRef[]; value?: string[]; onChange: (value: unknown) => void }) {
  return (
    labels.length > 0 && (
      <TextField
        select
        size="small"
        label="Label"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        slotProps={{
          inputLabel: { shrink: true },
          select: {
            multiple: true,
            displayEmpty: true,
            renderValue: (ids) => labels.filter((l) => (ids as string[]).includes(l.id)).map((l) => l.name).join(", ") || "Jedes Label",
          },
        }}
      >
        {labels.map((l) => (
          <MenuItem key={l.id} value={l.id}>
            {l.name}
          </MenuItem>
        ))}
      </TextField>
    )
  );
}

type FrameProps = {
  /** Controls that stay in view on phones, where the filters fold away. */
  lead?: ReactNode;
  /** Number of filters that are set. */
  active: number;
  /** Left out where resetting is offered elsewhere. */
  onReset?: () => void;
  /** Stands after the filters. */
  after?: ReactNode;
  /** Width in wide windows. */
  basis: number;
  max: number;
  children: ReactNode;
};

export function FilterFrame({ lead, active, onReset, after, basis, max, children }: FrameProps) {
  const id = useId();
  const narrow = useMediaQuery((t: Theme) => t.breakpoints.down("md"));
  const [unfolded, setUnfolded] = useState(false);
  const reset = active > 0 ? onReset : undefined;
  const selects = (
    <Box
      sx={{
        "& .MuiInputBase-root": { height: 40, fontSize: "0.875rem" },
        "& > :only-child": { maxWidth: { md: 240 } },
        display: "grid",
        flexGrow: 1,
        columnGap: { xs: 1.5, md: 1 },
        rowGap: 2,
        pt: { xs: 2, md: 0 },
        gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(auto-fit, minmax(120px, 1fr))" },
      }}
    >
      {children}
      {narrow && reset && <Button onClick={reset}>Filter zurücksetzen</Button>}
      {narrow && after}
    </Box>
  );

  return (
    <Box sx={{ flexShrink: 0, display: { md: "flex" }, flexWrap: "wrap", columnGap: 1, rowGap: 2 }}>
      {(lead || narrow) && (
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, whiteSpace: "nowrap", "& .MuiToggleButton-root": { px: { xs: 1.25, sm: 1.5 }, height: 40 } }}>
          {lead}
          {narrow && (
            <Button
              color="inherit"
              startIcon={<FilterListIcon />}
              aria-label={active > 0 ? `Filter, ${active} aktiv` : "Filter"}
              aria-expanded={unfolded}
              aria-controls={unfolded ? id : undefined}
              onClick={() => setUnfolded(!unfolded)}
              sx={{ px: 1, height: 40 }}
            >
              Filter{active > 0 && ` (${active})`}
            </Button>
          )}
        </Stack>
      )}
      {narrow ? (
        <Collapse in={unfolded} id={id} unmountOnExit>
          {selects}
        </Collapse>
      ) : (
        // As one group, so that in the list, with one filter more, all of them move to a second row together.
        <Stack direction="row" spacing={1} sx={{ flex: `1 1 ${basis}px`, minWidth: 0, maxWidth: max }}>
          {selects}
          {reset && (
            <Tooltip title="Filter zurücksetzen">
              <IconButton onClick={reset} sx={{ width: 40, height: 40 }}>
                <FilterListOffIcon />
              </IconButton>
            </Tooltip>
          )}
          {after}
        </Stack>
      )}
    </Box>
  );
}

/** Says below the finished column how far back it goes. */
export function FinishedNote({ children }: { children?: ReactNode }) {
  return (
    <Typography variant="body2" color="textSecondary" sx={{ px: 1.5, pt: 0.5, pb: 1.25 }}>
      Zeigt die letzten {finishedDays} Tage. {children}
    </Typography>
  );
}
