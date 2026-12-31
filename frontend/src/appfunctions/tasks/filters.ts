import type { Area, Task, TaskLabel, TaskStatus } from "../../api/gen";
import { daysLeft } from "../../shared/calendarDay";
import { isMine, isUnassigned } from "./access";
import { isColumn, type Column } from "./columns";
import { isClosed, isOverdue, statusLabel } from "./labels";

/** How far back the boards show finished tasks. */
export const finishedDays = 30;

export const statusFilterLabel = { ...statusLabel, all: "Alle, auch abgeschlossene" };
export const dueFilterLabel = { overdue: "Überfällig", today: "Heute", week: "Nächste 7 Tage", month: "Nächste 31 Tage", none: "Ohne Frist" };

type DueFilter = keyof typeof dueFilterLabel;

// Kept in the URL, so going back from a task leads to the same view. Without a status the list shows all unfinished tasks,
// the board ignores it. spalte is the column shown in narrow windows.
export type TaskFilters = { ansicht?: "liste"; spalte?: Column; bereich?: number; person?: number | "niemand"; status?: TaskStatus | "all"; frist?: DueFilter; label?: string[] };

export function parseTaskFilters(search: Record<string, unknown>): TaskFilters {
  const { ansicht, spalte, bereich, person, status, frist, label } = search;
  const labels = [label].flat().filter((id): id is string => typeof id === "string");
  return {
    ansicht: ansicht === "liste" ? ansicht : undefined,
    spalte: isColumn(spalte) ? spalte : undefined,
    bereich: typeof bereich === "number" ? bereich : undefined,
    person: typeof person === "number" || person === "niemand" ? person : undefined,
    status: typeof status === "string" && Object.hasOwn(statusFilterLabel, status) ? (status as TaskFilters["status"]) : undefined,
    frist: typeof frist === "string" && Object.hasOwn(dueFilterLabel, frist) ? (frist as DueFilter) : undefined,
    label: labels.length > 0 ? labels : undefined,
  };
}

// A link can name a label that has been deleted since.
export function knownLabels(filters: TaskFilters, labels: TaskLabel[]): TaskFilters {
  const known = filters.label?.filter((id) => labels.some((l) => l.id === id));
  return { ...filters, label: known?.length ? known : undefined };
}

// Or an area the reader cannot see. Unknown until the areas are loaded.
export function knownArea(filters: TaskFilters, areas: Area[] | undefined): TaskFilters {
  return areas && !areas.some((a) => a.id === filters.bereich) ? { ...filters, bereich: undefined } : filters;
}

export const noFilters = { bereich: undefined, person: undefined, status: undefined, frist: undefined, label: undefined } satisfies TaskFilters;

export const isFiltered = (filters: TaskFilters) => Object.keys(noFilters).some((name) => filters[name as keyof typeof noFilters] !== undefined);

export const needsClosed = ({ status }: TaskFilters) => status === "all" || (!!status && isClosed(status));

export function matchesDue(task: Pick<Task, "status" | "dueDate">, due: DueFilter): boolean {
  if (due === "overdue") {
    return isOverdue(task);
  }
  if (!task.dueDate) {
    return due === "none";
  }
  const days = daysLeft(task.dueDate);
  return days >= 0 && ((due === "today" && days === 0) || (due === "week" && days <= 7) || (due === "month" && days <= 31));
}

/** own: ids of the tasks /api/my-tasks returned, given if the person is the one looking. A new task that is not among them yet counts by the people it names. */
export function filterTasks(tasks: Task[], { bereich, person, status, frist, label }: TaskFilters, own?: ReadonlySet<string>): Task[] {
  const isOf = (t: Task, id: number) => (own ? own.has(t.id) || isMine(t, id) : t.responsible?.id === id || t.deputy?.id === id);
  return tasks.filter(
    (t) =>
      (!bereich || t.area.id === bereich) &&
      (!person || (person === "niemand" ? isUnassigned(t) && !(t.officeInCharge && isClosed(t.status)) : isOf(t, person))) &&
      (status === "all" || (status ? t.status === status : !isClosed(t.status))) &&
      (!frist || matchesDue(t, frist)) &&
      (label ?? []).every((id) => t.labels.some((l) => l.id === id)),
  );
}
