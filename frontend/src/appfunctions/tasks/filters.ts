import type { Task, TaskLabel, TaskStatus } from "../../api/gen";
import { daysLeft } from "../../shared/calendarDay";
import { isUnassigned } from "./access";
import { isColumn, type Column } from "./columns";
import { isClosed, isOverdue, statusLabel } from "./labels";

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

/** ownOffices also attributes finished tasks of these offices to the person, although such tasks name nobody. */
export function filterTasks(tasks: Task[], { bereich, person, status, frist, label }: TaskFilters, ownOffices: number[] = []): Task[] {
  const ownOffice = ({ office, officeInCharge, status: now }: Task) => officeInCharge && isClosed(now) && !!office && ownOffices.includes(office.id);
  return tasks.filter(
    (t) =>
      (!bereich || t.area.id === bereich) &&
      (!person || (person === "niemand" ? isUnassigned(t) && !(t.officeInCharge && isClosed(t.status)) : t.responsible?.id === person || t.deputy?.id === person || ownOffice(t))) &&
      (status === "all" || (status ? t.status === status : !isClosed(t.status))) &&
      (!frist || matchesDue(t, frist)) &&
      (label ?? []).every((id) => t.labels.some((l) => l.id === id)),
  );
}
