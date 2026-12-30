import type { Task, TaskLabel, TaskStatus } from "../../api/gen";
import { daysLeft } from "../../shared/calendarDay";
import { isUnassigned } from "./access";
import { isClosed, isOverdue, statusLabel } from "./labels";

export const statusFilterLabel = { ...statusLabel, all: "Alle, auch abgeschlossene" };
export const dueFilterLabel = { overdue: "Überfällig", today: "Heute", week: "Nächste 7 Tage", month: "Nächste 31 Tage", none: "Ohne Frist" };

type DueFilter = keyof typeof dueFilterLabel;

// Kept in the URL, so going back from a task leads to the same list. Without a status all unfinished tasks are shown.
export type TaskFilters = { bereich?: number; person?: number | "niemand"; status?: TaskStatus | "all"; frist?: DueFilter; label?: string[] };

export function parseTaskFilters(search: Record<string, unknown>): TaskFilters {
  const { bereich, person, status, frist, label } = search;
  const labels = [label].flat().filter((id): id is string => typeof id === "string");
  return {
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

export const needsClosed = ({ status }: TaskFilters) => status === "all" || (!!status && isClosed(status));

function matchesDue(task: Task, due: DueFilter): boolean {
  if (due === "overdue") {
    return isOverdue(task);
  }
  if (!task.dueDate) {
    return due === "none";
  }
  const days = daysLeft(task.dueDate);
  return days >= 0 && ((due === "today" && days === 0) || (due === "week" && days <= 7) || (due === "month" && days <= 31));
}

export function filterTasks(tasks: Task[], { bereich, person, status, frist, label }: TaskFilters): Task[] {
  return tasks.filter(
    (t) =>
      (!bereich || t.area.id === bereich) &&
      (!person || (person === "niemand" ? isUnassigned(t) && !(t.officeInCharge && isClosed(t.status)) : t.responsible?.id === person || t.deputy?.id === person)) &&
      (status === "all" || (status ? t.status === status : !isClosed(t.status))) &&
      (!frist || matchesDue(t, frist)) &&
      (label ?? []).every((id) => t.labels.some((l) => l.id === id)),
  );
}
