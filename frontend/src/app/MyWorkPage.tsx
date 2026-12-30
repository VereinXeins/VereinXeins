import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import AddIcon from "@mui/icons-material/Add";
import AssignmentIndOutlinedIcon from "@mui/icons-material/AssignmentIndOutlined";
import FilterListIcon from "@mui/icons-material/FilterList";
import FilterListOffIcon from "@mui/icons-material/FilterListOff";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import type { Theme } from "@mui/material/styles";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";

import { dataWhileAllowed } from "../api/errors";
import type { MyProcessStep, MyTask, TaskPriority, Tenant } from "../api/gen";
import { listAreasOptions, listMyProcessStepsOptions, listMyTasksOptions } from "../api/gen/@tanstack/react-query.gen";
import { canCreateTasks, canSeeTasks, taskPath } from "../appfunctions/tasks/access";
import { Board, type BoardItem } from "../appfunctions/tasks/Board";
import { isColumn, type Column } from "../appfunctions/tasks/columns";
import { dueFilterLabel, matchesDue } from "../appfunctions/tasks/filters";
import { TaskSpaceProvider, useClubSpace } from "../appfunctions/tasks/space";
import { DueBadge, Badge, TaskCard } from "../appfunctions/tasks/TaskCard";
import { TaskDialog } from "../appfunctions/tasks/TaskDialog";
import { priorityRank, stepDue } from "../appfunctions/tasks/todos";
import { useMoveTask } from "../appfunctions/tasks/useMoveTask";
import { useMe } from "../features/auth/session";
import { canSeeProcesses, runPath } from "../processes/access";
import { stepReason } from "../processes/labels";
import { dayFromToday } from "../shared/calendarDay";
import { ErrorAlert } from "../shared/ErrorAlert";
import { ListPage } from "../shared/ListPage";
import { byDueDate } from "../shared/todo";
import { parseMyWorkFilters, type MyWorkFilters } from "./myWork";
import { useStepTicks } from "./useStepTicks";

const finishedDays = 30;
const ANY = "";

type Entry = BoardItem & { dueDate?: string; priority: TaskPriority };

export function MyWorkPage() {
  const { tenants } = useMe();
  const filters: MyWorkFilters = useSearch({ from: "/authed/meine-aufgaben" });
  const navigate = useNavigate();
  const change = (changed: Record<string, unknown>) => void navigate({ to: "/meine-aufgaben", search: parseMyWorkFilters({ ...filters, ...changed }), replace: true });

  const taskClubs = tenants.filter(canSeeTasks);
  const stepClubs = tenants.filter(canSeeProcesses);
  const clubs = tenants.filter((t) => canSeeTasks(t) || canSeeProcesses(t));
  const tasks = useQuery({ ...listMyTasksOptions({ query: { closedSince: dayFromToday(-finishedDays) } }), enabled: taskClubs.length > 0 });
  const steps = useQuery({ ...listMyProcessStepsOptions(), enabled: stepClubs.length > 0 });
  const sources = [...(taskClubs.length > 0 ? [tasks] : []), ...(stepClubs.length > 0 ? [steps] : [])];

  // Cached entries survive a failed refetch, but not the loss of access to their club.
  const myTasks = dataWhileAllowed(tasks)?.filter((t) => !t.private && taskClubs.some((c) => c.id === t.tenant.id)) ?? [];
  const mySteps = dataWhileAllowed(steps)?.filter((s) => stepClubs.some((c) => c.id === s.tenant.id)) ?? [];

  // A link can name a club that was left or a label that nothing carries any more.
  const verein = clubs.some((c) => c.id === filters.verein) ? filters.verein : undefined;
  const inClub = <T extends { tenant: { id: string } }>(all: T[]) => (verein ? all.filter((e) => e.tenant.id === verein) : all);
  const labels = new Map(inClub(myTasks).flatMap((t) => t.task.labels.map((l) => [l.id, `${l.name} · ${t.tenant.name}`])));
  const known = filters.label?.filter((id) => labels.has(id));
  const shown: MyWorkFilters = { ...filters, verein, label: known?.length ? known : undefined };

  return (
    // The long word of the title does not fit next to the icon on phones otherwise.
    <Box sx={{ "@media (max-width: 599.95px)": { "& h1": { fontSize: "1.75rem" } } }}>
      <ListPage wide icon={<AssignmentIndOutlinedIcon />} title="Meine Vereinsaufgaben" description="Deine Aufgaben aus allen Vereinen und dem Bezirk." action={<NewTaskButton />}>
        <ErrorAlert error={sources.find((q) => q.error)?.error} />
        <Filters clubs={clubs} labels={[...labels]} filters={shown} onChange={change} />
        {sources.some((q) => q.isPending) ? <CircularProgress /> : <WorkBoard tasks={inClub(myTasks)} steps={inClub(mySteps)} showClub={clubs.length > 1} filters={shown} onChange={change} />}
      </ListPage>
    </Box>
  );
}

type BoardProps = { tasks: MyTask[]; steps: MyProcessStep[]; showClub: boolean; filters: MyWorkFilters; onChange: (changed: Record<string, unknown>) => void };

function WorkBoard({ tasks, steps, showClub, filters: { label, frist, spalte }, onChange }: BoardProps) {
  const { move, isPending, error, dialog } = useMoveTask();
  const area = useRef<HTMLDivElement>(null);
  const ticks = useStepTicks(
    () => area.current,
    () => area.current,
  );
  const due = (dueDate: string | undefined, status: MyTask["status"]) => !frist || matchesDue({ dueDate, status }, frist);

  const taskEntries = tasks
    .filter((t) => (label ?? []).every((id) => t.task.labels.some((l) => l.id === id)) && due(t.nextDue, t.status))
    .flatMap((t): Entry[] => {
      // Who only has steps of a task has something to do, whatever the task is up to.
      const onlySteps = t.role === "step";
      const column: Column | undefined = onlySteps ? "open" : isColumn(t.status) ? t.status : undefined;
      if (!column) {
        return [];
      }
      const to = taskPath(t);
      const pending = isPending(t.id);
      const onMove = !onlySteps && t.task.canEdit ? (next: MyTask["status"]) => move(t.task, t.tenant.id, next) : undefined;
      const own = t.role === "responsible" ? [] : t.ownSteps;
      // Who only has steps sees their dates at the boxes.
      const fromStep = onlySteps ? undefined : stepDue(t);
      const task = onlySteps ? { ...t.task, dueDate: undefined, waitingFor: undefined } : t.task;
      return [
        {
          key: t.id,
          title: t.title,
          column,
          dueDate: t.nextDue,
          priority: t.priority,
          onMove: pending ? undefined : onMove,
          card: (
            <TaskCard
              task={task}
              to={to}
              club={showClub ? t.tenant.name : undefined}
              pending={pending}
              onMove={onMove}
              badges={
                <>
                  {fromStep && <DueBadge prefix="Teilschritt: " dueDate={fromStep} status={t.status} />}
                  {t.role === "deputy" && <Badge>Vertretung</Badge>}
                </>
              }
            >
              {own.length > 0 && (
                // In the small type of the card, not in that of a list.
                <Box sx={{ "& .MuiFormControlLabel-root": { ml: -1.25 }, "& .MuiFormControlLabel-label": { fontSize: "0.875rem" }, "& .MuiFormControlLabel-root ~ *": { ml: 3.5, mt: -1, mb: 0.5 } }}>{ticks.boxes(t, own, to)}</Box>
              )}
            </TaskCard>
          ),
        },
      ];
    });

  // Process steps carry no labels.
  const stepItems = steps
    .filter((s) => !label && due(s.dueDate, "open"))
    .map((s): Entry => ({ key: s.id, title: s.title, column: "open", dueDate: s.dueDate, priority: "normal", card: <StepCard step={s} showClub={showClub} /> }));

  const items = [...taskEntries, ...stepItems].sort((a, b) => byDueDate(a, b) || priorityRank[a.priority] - priorityRank[b.priority]);

  return (
    <>
      <ErrorAlert error={error} />
      <ErrorAlert error={ticks.error} />
      <Box ref={area} tabIndex={-1} sx={{ display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0, outline: 0 }}>
        <Board
          items={items}
          column={spalte ?? "open"}
          onColumn={(next) => onChange({ spalte: next })}
          quickAdd={(column) =>
            column === "done" && (
              <Typography variant="body2" color="textSecondary" sx={{ px: 1.5, pt: 0.5, pb: 1.25 }}>
                Zeigt die letzten {finishedDays} Tage.
              </Typography>
            )
          }
        />
      </Box>
      {dialog}
    </>
  );
}

function StepCard({ step, showClub }: { step: MyProcessStep; showClub: boolean }) {
  return (
    <Box sx={{ px: 1.5, py: 1 }}>
      {showClub && (
        <Typography variant="caption" color="textSecondary" component="div" sx={{ overflowWrap: "anywhere" }}>
          {step.tenant.name}
        </Typography>
      )}
      <Typography
        component={Link}
        to={runPath(step)}
        draggable={false}
        variant="body2"
        sx={{ display: "block", color: "text.primary", textDecoration: "none", overflowWrap: "anywhere", "&:focus-visible": { outline: 0 }, "&::after": { content: '""', position: "absolute", inset: 0 } }}
      >
        {step.title}
      </Typography>
      <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.5, mt: 0.75 }}>
        {step.dueDate && <DueBadge dueDate={step.dueDate} status="open" />}
        <Badge icon={<AccountTreeOutlinedIcon />}>{step.runTitle}</Badge>
        <Badge>{stepReason(step)}</Badge>
      </Stack>
    </Box>
  );
}

type FiltersProps = { clubs: Tenant[]; labels: [string, string][]; filters: MyWorkFilters; onChange: (changed: Record<string, unknown>) => void };

function Filters({ clubs, labels, filters, onChange }: FiltersProps) {
  const id = useId();
  const narrow = useMediaQuery((t: Theme) => t.breakpoints.down("md"));
  const [unfolded, setUnfolded] = useState(false);
  // The only club is no choice.
  const club = clubs.length > 1 ? filters.verein : undefined;
  const active = [club, filters.label, filters.frist].filter(Boolean).length;
  const reset = () => onChange({ verein: undefined, label: undefined, frist: undefined });

  const select = (label: string, name: "verein" | "frist", any: string, options: [string, string][]) => (
    <TextField
      select
      size="small"
      label={label}
      value={filters[name] ?? ANY}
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

  const selects = (
    <Box
      sx={{
        "& .MuiInputBase-root": { height: 40, fontSize: "0.875rem" },
        display: "grid",
        flexGrow: 1,
        columnGap: { xs: 1.5, md: 1 },
        rowGap: 2,
        pt: { xs: 2, md: 0 },
        gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 240px))" },
      }}
    >
      {clubs.length > 1 && select("Verein", "verein", "Alle Vereine", clubs.map((c) => [c.id, c.name]))}
      {select("Frist", "frist", "Jede Frist", Object.entries(dueFilterLabel))}
      {labels.length > 0 && (
        <TextField
          select
          size="small"
          label="Label"
          value={filters.label ?? []}
          onChange={(e) => onChange({ label: e.target.value })}
          slotProps={{
            inputLabel: { shrink: true },
            select: {
              multiple: true,
              displayEmpty: true,
              renderValue: (ids) => labels.filter(([key]) => (ids as string[]).includes(key)).map(([, name]) => name).join(", ") || "Jedes Label",
            },
          }}
        >
          {labels.map(([key, name]) => (
            <MenuItem key={key} value={key}>
              {name}
            </MenuItem>
          ))}
        </TextField>
      )}
      {narrow && active > 0 && <Button onClick={reset}>Filter zurücksetzen</Button>}
    </Box>
  );

  if (narrow) {
    return (
      <Box sx={{ flexShrink: 0 }}>
        <Button
          color="inherit"
          startIcon={<FilterListIcon />}
          aria-label={active > 0 ? `Filter, ${active} aktiv` : "Filter"}
          aria-expanded={unfolded}
          aria-controls={unfolded ? id : undefined}
          onClick={() => setUnfolded(!unfolded)}
          sx={{ height: 40 }}
        >
          Filter{active > 0 && ` (${active})`}
        </Button>
        <Collapse in={unfolded} id={id} unmountOnExit>
          {selects}
        </Collapse>
      </Box>
    );
  }
  return (
    <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
      {selects}
      {active > 0 && (
        <Tooltip title="Filter zurücksetzen">
          <IconButton onClick={reset} sx={{ width: 40, height: 40 }}>
            <FilterListOffIcon />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  );
}

function NewTaskButton() {
  const allowed = useMe().tenants.filter((t) => canSeeTasks(t) && canCreateTasks(t));
  // A task needs an active area of one's own, as on the board of the club.
  const areas = useQueries({ queries: allowed.map((t) => listAreasOptions({ path: { tenantId: t.id } })) });
  const clubs = areas.some((q) => q.isPending) ? [] : allowed.filter((_, i) => areas[i]?.data?.some((a) => a.active));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [chosen, setChosen] = useState<string>();
  const tenant = clubs.find((c) => c.id === chosen);
  const several = clubs.length > 1;

  return (
    clubs.length > 0 && (
      <>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          aria-haspopup={several ? "menu" : "dialog"}
          onClick={(e) => (several ? setAnchor(e.currentTarget) : setChosen(clubs[0]!.id))}
          sx={{ flexShrink: 0 }}
        >
          Aufgabe
        </Button>
        <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
          {clubs.map((c) => (
            <MenuItem
              key={c.id}
              onClick={() => {
                setAnchor(null);
                setChosen(c.id);
              }}
            >
              {c.name}
            </MenuItem>
          ))}
        </Menu>
        {tenant && <NewTask tenant={tenant} onClose={() => setChosen(undefined)} />}
      </>
    )
  );
}

function NewTask({ tenant, onClose }: { tenant: Tenant; onClose: () => void }) {
  return (
    <TaskSpaceProvider value={useClubSpace(tenant)}>
      <TaskDialog onClose={onClose} />
    </TaskSpaceProvider>
  );
}
