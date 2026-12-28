import AddIcon from "@mui/icons-material/Add";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import MenuItem from "@mui/material/MenuItem";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Task } from "../../api/gen";
import { listAreasOptions, listTasksOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { ListPage } from "../../shared/ListPage";
import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";
import { isMine } from "./access";
import { dueFilterLabel, filterTasks, needsClosed, parseTaskFilters, statusFilterLabel, type TaskFilters } from "./filters";
import { TaskDialog } from "./TaskDialog";
import { TaskList } from "./TaskList";

export function MyTasksPage() {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const query = useQuery(listTasksOptions({ path: { tenantId } }));
  const tasks = dataWhileAllowed(query);

  return (
    <TasksFrame tab="mine" error={query.error} loading={query.isPending}>
      {tasks && (
        <PagedTasks
          scrollKey="mine"
          tasks={tasks.filter((t) => isMine(t, me.user.id))}
          empty={<EmptyState icon={<TaskAltOutlinedIcon />} title="Für dich ist gerade nichts zu tun" text="Hier stehen offene Aufgaben, für die du verantwortlich bist oder die du vertrittst." />}
        />
      )}
    </TasksFrame>
  );
}

export function AllTasksPage() {
  const { id: tenantId } = useTenant();
  const filters = useSearch({ from: "/authed/vereine/$tenantId/aufgaben/alle" });
  const navigate = useNavigate();
  const query = useQuery(listTasksOptions({ path: { tenantId }, query: { includeClosed: needsClosed(filters) } }));
  const tasks = dataWhileAllowed(query);
  const setFilter = (changed: Record<string, unknown>) =>
    navigate({ to: "/vereine/$tenantId/aufgaben/alle", params: { tenantId }, search: parseTaskFilters({ ...filters, ...changed }), replace: true });
  const filterKey = [filters.bereich, filters.person, filters.status, filters.frist].join("-");
  const filtered = Object.values(filters).some((value) => value !== undefined);

  return (
    <TasksFrame tab="all" error={query.error} loading={query.isPending}>
      <Filters tasks={tasks ?? []} filters={filters} onChange={setFilter} />
      {tasks && (
        <PagedTasks
          key={filterKey}
          scrollKey={filterKey}
          tasks={filterTasks(tasks, filters)}
          empty={
            filtered ? (
              <EmptyState
                icon={<TaskAltOutlinedIcon />}
                title="Keine Aufgaben für diese Filter"
                action={<Button onClick={() => setFilter({ bereich: undefined, person: undefined, status: undefined, frist: undefined })}>Filter zurücksetzen</Button>}
              />
            ) : (
              <EmptyState icon={<TaskAltOutlinedIcon />} title="Keine offenen Aufgaben" text="Halte fest, was zu tun ist, wer sich kümmert und bis wann." />
            )
          }
        />
      )}
    </TasksFrame>
  );
}

function TasksFrame({ tab, error, loading, children }: { tab: "mine" | "all"; error: unknown; loading: boolean; children: ReactNode }) {
  const { id: tenantId } = useTenant();
  const base = `/vereine/${tenantId}/aufgaben`;
  const areas = useQuery(listAreasOptions({ path: { tenantId } }));
  const canCreate = areas.data?.some((a) => a.active);
  const [creating, setCreating] = useState(false);

  return (
    <ListPage
      icon={<TaskAltOutlinedIcon />}
      title="Aufgaben"
      description="Was ist zu tun, wer kümmert sich und bis wann?"
      action={
        canCreate && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
            Aufgabe anlegen
          </Button>
        )
      }
    >
      <Tabs value={tab} textColor="inherit" indicatorColor="secondary" aria-label="Ansicht" sx={{ flexShrink: 0 }}>
        <Tab value="mine" label="Meine Aufgaben" component={Link} to={base} />
        <Tab value="all" label="Alle Aufgaben" component={Link} to={`${base}/alle`} />
      </Tabs>
      <ErrorAlert error={error ?? areas.error} />
      {loading && <CircularProgress />}
      {areas.data?.length === 0 ? (
        <EmptyState icon={<TaskAltOutlinedIcon />} title="Noch kein Bereich für dich" text="Aufgaben gehören zu einem Bereich. Ein Admin deines Vereins kann dir einen zuordnen." />
      ) : (
        children
      )}
      {creating && <TaskDialog onClose={() => setCreating(false)} />}
    </ListPage>
  );
}

function PagedTasks({ tasks, empty, scrollKey }: { tasks: Task[]; empty: ReactNode; scrollKey: string }) {
  const pages = usePages(tasks);
  if (tasks.length === 0) {
    return empty;
  }
  return (
    <PagedList label="Aufgaben" pager={pages.pager} scrollKey={scrollKey}>
      <TaskList tasks={pages.rows} />
    </PagedList>
  );
}

const ANY = "";

function Filters({ tasks, filters, onChange }: { tasks: Task[]; filters: TaskFilters; onChange: (changed: Record<string, unknown>) => void }) {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const areas = useQuery(listAreasOptions({ path: { tenantId } }));
  const people = new Map([[me.user.id, `${me.user.displayName} (ich)`]]);
  for (const person of tasks.flatMap((t) => [t.responsible, t.deputy])) {
    if (person && !people.has(person.id)) {
      people.set(person.id, person.displayName);
    }
  }
  if (typeof filters.person === "number" && !people.has(filters.person)) {
    people.set(filters.person, "Ausgewählte Person");
  }
  const areaOptions = areas.data?.map((a): [number, string] => [a.id, a.active ? a.name : `${a.name} (deaktiviert)`]) ?? [];

  const select = (label: string, name: keyof TaskFilters, any: string, options: [string | number, string][]) => {
    const value = filters[name];
    return (
      <TextField
        select
        size="small"
        label={label}
        value={options.some(([key]) => key === value) ? value : ANY}
        onChange={(e) => onChange({ [name]: e.target.value === ANY ? undefined : e.target.value })}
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
  };

  return (
    <Box sx={{ display: "grid", gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" } }}>
      {select("Bereich", "bereich", "Alle Bereiche", areaOptions)}
      {select("Person", "person", "Alle Personen", [["niemand", "Ohne verantwortliche Person"], ...people])}
      {select("Status", "status", "Nicht abgeschlossen", Object.entries(statusFilterLabel))}
      {select("Frist", "frist", "Jede Frist", Object.entries(dueFilterLabel))}
    </Box>
  );
}
