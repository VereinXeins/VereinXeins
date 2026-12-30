import AddIcon from "@mui/icons-material/Add";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import MuiLink from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { createLink, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Area, Task } from "../../api/gen";
import { listAreasOptions, listMyTasksOptions, listTaskLabelsOptions, listTasksOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { dayFromToday } from "../../shared/calendarDay";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { ListPage } from "../../shared/ListPage";
import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";
import { Board, type BoardItem } from "./Board";
import { isColumn, type Column } from "./columns";
import { FilterBar } from "./FilterBar";
import { filterTasks, isFiltered, knownArea, knownLabels, needsClosed, noFilters, parseTaskFilters, type TaskFilters } from "./filters";
import { LabelsDialog } from "./LabelsDialog";
import { QuickAdd } from "./QuickAdd";
import { useTaskSpace } from "./space";
import { TaskCard } from "./TaskCard";
import { TaskDialog } from "./TaskDialog";
import { TaskList } from "./TaskList";
import { useMoveTask } from "./useMoveTask";

const TextLink = createLink(MuiLink);

const finishedDays = 30;

type Change = (changed: Record<string, unknown>) => void;
type ViewProps = { tasks: Task[]; filters: TaskFilters; own?: ReadonlySet<string>; onChange: Change };

type PageProps = { icon: ReactNode; title: string; description?: string; notice?: ReactNode };

const clubPage: PageProps = { icon: <TaskAltOutlinedIcon />, title: "Aufgaben", description: "Was ist zu tun, wer kümmert sich und bis wann?" };

export function TasksPage() {
  const { id: tenantId } = useTenant();
  const filters = useSearch({ from: "/authed/vereine/$tenantId/aufgaben" });
  const navigate = useNavigate();
  const change: Change = (changed) =>
    void navigate({ to: "/vereine/$tenantId/aufgaben", params: { tenantId }, search: parseTaskFilters({ ...filters, ...changed }), replace: true });
  return <TasksView filters={filters} onChange={change} />;
}

export function TasksView({ filters, onChange, page: { notice, ...header } = clubPage }: { filters: TaskFilters; onChange: Change; page?: PageProps }) {
  const me = useMe();
  const { tenantId = "", isPrivate, canCreate, canManageLabels } = useTaskSpace();
  const enabled = !!tenantId;
  // A space that did not exist when the page opened is empty. Waiting for it would discard the typed title.
  const [isNew] = useState(!enabled);
  const path = { tenantId };
  const isList = filters.ansicht === "liste";
  // The area of a private space is never shown.
  const areas = useQuery({ ...listAreasOptions({ path }), enabled: enabled && !isPrivate });
  const activeAreas = areas.data?.filter((a) => a.active) ?? [];
  const labelQuery = useQuery({ ...listTaskLabelsOptions({ path }), enabled });
  const labels = dataWhileAllowed(labelQuery) ?? [];
  // The list reaches back without a limit.
  const closedSince = !isList ? dayFromToday(-finishedDays) : needsClosed(filters) ? "1970-01-01" : undefined;
  const query = useQuery({ ...listTasksOptions({ path, query: isList ? { includeClosed: needsClosed(filters) } : { closedSince } }), enabled });
  const tasks = dataWhileAllowed(query) ?? (isNew ? [] : undefined);
  const onlyMine = !isPrivate && filters.person === me.user.id;
  const mine = useQuery({ ...listMyTasksOptions({ query: { closedSince } }), enabled: enabled && onlyMine });
  const own = onlyMine ? new Set(mine.data?.map((t) => t.id)) : undefined;
  const shown = knownArea(knownLabels(isPrivate ? { ...filters, bereich: undefined, person: undefined } : filters, labels), areas.data);
  const [creating, setCreating] = useState(false);
  const [managingLabels, setManagingLabels] = useState(false);

  return (
    <ListPage
      wide
      {...header}
      description={isList ? header.description : undefined}
      action={
        canCreate &&
        (isPrivate || activeAreas.length > 0) && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)} sx={{ flexShrink: 0 }}>
            Aufgabe
          </Button>
        )
      }
    >
      {notice}
      <ErrorAlert error={query.error ?? labelQuery.error ?? areas.error ?? (onlyMine && mine.error)} />
      {areas.data?.length === 0 ? (
        <EmptyState icon={<TaskAltOutlinedIcon />} title="Noch kein Bereich für dich" text="Aufgaben gehören zu einem Bereich. Ein Admin deines Vereins kann dir einen zuordnen." />
      ) : (
        <>
          <FilterBar tasks={tasks ?? []} areas={areas.data ?? []} labels={labels} filters={shown} solo={isPrivate} onChange={onChange} onLabels={canManageLabels ? () => setManagingLabels(true) : undefined} />
          {((!tasks && query.isPending) || (isList && mine.isLoading)) && <CircularProgress />}
          {tasks && !isList && <BoardView tasks={tasks} areas={activeAreas} filters={shown} own={own} onChange={onChange} />}
          {tasks && isList && !mine.isLoading && <ListView tasks={tasks} filters={shown} own={own} onChange={onChange} />}
        </>
      )}
      {creating && <TaskDialog onClose={() => setCreating(false)} />}
      {managingLabels && <LabelsDialog onClose={() => setManagingLabels(false)} />}
    </ListPage>
  );
}

function BoardView({ tasks, areas, filters, own, onChange }: ViewProps & { areas: Area[] }) {
  const { tenantId = "", isPrivate, canCreate, taskPath } = useTaskSpace();
  const { move, isPending, error, dialog } = useMoveTask();
  // Finishing a task ends the own steps in it, but the card should not vanish right after it was moved.
  const [movedOwn, setMovedOwn] = useState<string[]>([]);
  const matching = (all: Task[]) => filterTasks(all, { ...filters, status: "all" }, own && new Set([...own, ...movedOwn]));

  const items = matching(tasks).flatMap((t): BoardItem[] => {
    const onMove = t.canEdit
      ? (to: Task["status"]) => {
          if (own) {
            setMovedOwn([...movedOwn, t.id]);
          }
          move(t, tenantId, to);
        }
      : undefined;
    const pending = isPending(t.id);
    return isColumn(t.status)
      ? [{ key: t.id, title: t.title, column: t.status, onMove: pending ? undefined : onMove, card: <TaskCard task={t} to={taskPath(t.id)} pending={pending} solo={isPrivate} onMove={onMove} /> }]
      : [];
  });

  const below = (column: Column) => {
    if (column === "done") {
      return (
        <Typography variant="body2" color="textSecondary" sx={{ px: 1.5, pt: 0.5, pb: 1.25 }}>
          Zeigt die letzten {finishedDays} Tage.{" "}
          <TextLink to="." search={{ ...filters, ansicht: "liste", status: "done" }} color="inherit">
            Ältere in der Liste
          </TextLink>
        </Typography>
      );
    }
    return (
      column !== "waiting" && canCreate && (isPrivate || areas.length > 0) && <QuickAdd key={column} status={column} areas={areas} areaId={filters.bereich} isShown={(t) => matching([t]).length > 0} />
    );
  };

  return (
    <>
      <ErrorAlert error={error} />
      <Board items={items} column={filters.spalte ?? "open"} onColumn={(spalte) => onChange({ spalte })} quickAdd={below} />
      {dialog}
    </>
  );
}

function ListView({ tasks, filters, own, onChange }: ViewProps) {
  const { isPrivate } = useTaskSpace();
  const filterKey = [filters.bereich, filters.person, filters.status, filters.frist, filters.label].join("-");
  return (
    <PagedTasks
      key={filterKey}
      scrollKey={filterKey}
      tasks={filterTasks(tasks, filters, own)}
      empty={
        isFiltered(filters) ? (
          <EmptyState icon={<TaskAltOutlinedIcon />} title="Keine Aufgaben für diese Filter" action={<Button onClick={() => onChange(noFilters)}>Filter zurücksetzen</Button>} />
        ) : (
          <EmptyState icon={<TaskAltOutlinedIcon />} title="Keine offenen Aufgaben" text={isPrivate ? "Halte fest, was zu tun ist und bis wann." : "Halte fest, was zu tun ist, wer sich kümmert und bis wann."} />
        )
      }
    />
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
