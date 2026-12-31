import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import AddIcon from "@mui/icons-material/Add";
import AssignmentIndOutlinedIcon from "@mui/icons-material/AssignmentIndOutlined";
import SupervisorAccountOutlinedIcon from "@mui/icons-material/SupervisorAccountOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useRef, useState } from "react";

import { dataWhileAllowed } from "../api/errors";
import type { MyProcessStep, MyTask, TaskLabelRef, TaskPriority, Tenant } from "../api/gen";
import { listAreasOptions, listMyProcessStepsOptions, listMyTasksOptions } from "../api/gen/@tanstack/react-query.gen";
import { canCreateTasks, canSeeTasks } from "../appfunctions/tasks/access";
import { Board, type BoardItem } from "../appfunctions/tasks/Board";
import { isColumn, type Column } from "../appfunctions/tasks/columns";
import { FilterFrame, FilterSelect, FinishedNote, LabelSelect } from "../appfunctions/tasks/FilterBar";
import { dueFilterLabel, finishedDays, matchesDue } from "../appfunctions/tasks/filters";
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

type Entry = BoardItem & { dueDate?: string; priority: TaskPriority };

export function MyWorkPage() {
  const { tenants } = useMe();
  const filters: MyWorkFilters = useSearch({ from: "/authed/meine-aufgaben" });
  const navigate = useNavigate();
  const change = (changed: Record<string, unknown>) => void navigate({ to: "/meine-aufgaben", search: parseMyWorkFilters({ ...filters, ...changed }), replace: true });

  const taskClubs = tenants.filter(canSeeTasks);
  const stepClubs = tenants.filter(canSeeProcesses);
  const clubs = tenants.filter((t) => canSeeTasks(t) || canSeeProcesses(t));
  const creating = taskClubs.filter(canCreateTasks);
  const areas = useQueries({ queries: creating.map((t) => listAreasOptions({ path: { tenantId: t.id } })) });
  // A task needs an active area of one's own, as on the board of the club.
  const creatable = areas.some((q) => q.isPending) ? [] : creating.filter((_, i) => areas[i]?.data?.some((a) => a.active));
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
    // On phones the title shares its row with the button.
    <Box sx={{ "@media (max-width: 599.95px)": { "& h1": { fontSize: "1.375rem" } } }}>
      <ListPage wide icon={<AssignmentIndOutlinedIcon />} title="Meine Vereinsaufgaben" action={<NewTaskButton clubs={creatable} />}>
        <ErrorAlert error={[...sources, ...areas].find((q) => q.error)?.error} />
        <Filters clubs={clubs} labels={[...labels].map(([id, name]) => ({ id, name }))} filters={shown} onChange={change} />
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
      const pending = isPending(t.id);
      const onMove = !onlySteps && t.task.canEdit ? (next: MyTask["status"]) => move(t.task, t.tenant.id, next) : undefined;
      const own = t.role === "responsible" ? [] : t.ownSteps;
      // Who only has steps sees their dates at the boxes. A step without one is due with the task.
      const fromStep = onlySteps ? undefined : stepDue(t);
      const task = onlySteps ? { ...t.task, dueDate: t.ownSteps.some((s) => !s.dueDate) ? t.dueDate : undefined, waitingFor: undefined } : t.task;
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
              tenantId={t.tenant.id}
              club={showClub ? t.tenant.name : undefined}
              pending={pending}
              onMove={onMove}
              badges={
                <>
                  {fromStep && <DueBadge prefix="Teilschritt: " dueDate={fromStep} status={t.status} />}
                  {t.role === "deputy" && <Badge icon={<SupervisorAccountOutlinedIcon />}>Vertretung</Badge>}
                </>
              }
            >
              {own.length > 0 && ticks.boxes(t, own, true)}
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
column === "done" && <FinishedNote />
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

type FiltersProps = { clubs: Tenant[]; labels: TaskLabelRef[]; filters: MyWorkFilters; onChange: (changed: Record<string, unknown>) => void };

function Filters({ clubs, labels, filters, onChange }: FiltersProps) {
  // The only club is no choice.
  const several = clubs.length > 1;
  const active = [several && filters.verein, filters.label, filters.frist].filter(Boolean).length;

  return (
    <FilterFrame active={active} onReset={() => onChange({ verein: undefined, label: undefined, frist: undefined })} basis={420} max={768}>
      {several && <FilterSelect label="Verein" value={filters.verein} any="Alle Vereine" options={clubs.map((c) => [c.id, c.name])} onChange={(verein) => onChange({ verein })} />}
      <FilterSelect label="Frist" value={filters.frist} any="Jede Frist" options={Object.entries(dueFilterLabel)} onChange={(frist) => onChange({ frist })} />
      <LabelSelect labels={labels} value={filters.label} onChange={(label) => onChange({ label })} />
    </FilterFrame>
  );
}

/** Offers the clubs in which a task can be created. */
function NewTaskButton({ clubs }: { clubs: Tenant[] }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [chosen, setChosen] = useState<Tenant>();
  const several = clubs.length > 1;

  return (
    <>
      {clubs.length > 0 && (
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          aria-haspopup={several ? "menu" : "dialog"}
          onClick={(e) => (several ? setAnchor(e.currentTarget) : setChosen(clubs[0]))}
          sx={{ flexShrink: 0 }}
        >
          Aufgabe
        </Button>
      )}
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {clubs.map((c) => (
          <MenuItem
            key={c.id}
            onClick={() => {
              setAnchor(null);
              setChosen(c);
            }}
          >
            {c.name}
          </MenuItem>
        ))}
      </Menu>
      {/* Stays open with what is typed in, even if the club is no longer offered after a reload. */}
      {chosen && <NewTask tenant={chosen} onClose={() => setChosen(undefined)} />}
    </>
  );
}

function NewTask({ tenant, onClose }: { tenant: Tenant; onClose: () => void }) {
  return (
    <TaskSpaceProvider value={useClubSpace(tenant)}>
      <TaskDialog onClose={onClose} />
    </TaskSpaceProvider>
  );
}
