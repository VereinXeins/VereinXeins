import type { Task, TaskPriority, TaskStatus } from "../../api/gen";
import { daysLeft } from "../../shared/calendarDay";
import { formatDate } from "../../shared/format";

export const statusLabel: Record<TaskStatus, string> = {
  idea: "Idee",
  open: "Offen",
  in_progress: "In Arbeit",
  waiting: "Wartet auf",
  done: "Erledigt",
  discarded: "Verworfen",
};

export const priorityLabel: Record<TaskPriority, string> = { normal: "Normal", important: "Wichtig", very_important: "Sehr wichtig" };

export const isClosed = (status: TaskStatus) => status === "done" || status === "discarded";

export const isOverdue = ({ status, dueDate }: Pick<Task, "status" | "dueDate">) => !isClosed(status) && !!dueDate && daysLeft(dueDate) < 0;

// Finished tasks of an office name nobody, so that the past is not credited to whoever holds it today.
export function inChargeLabel({ office, officeInCharge, responsible, deputy, status }: Pick<Task, "office" | "officeInCharge" | "responsible" | "deputy" | "status">): string {
  const inCharge = officeInCharge ? office : undefined;
  if (inCharge && isClosed(status)) {
    return inCharge.name;
  }
  const noAccess = (responsible ?? deputy)?.hasAccess === false;
  const person = responsible
    ? `${responsible.displayName}${noAccess ? " (kein Zugang)" : ""}`
    : deputy && `${deputy.displayName} (Vertretung${noAccess ? ", kein Zugang" : ""})`;
  if (inCharge) {
    return `${inCharge.name} · ${person ?? "Amt unbesetzt"}`;
  }
  return person ?? "Niemand zuständig";
}

export function dueLabel(dueDate: string, now = new Date()): string {
  const days = daysLeft(dueDate, now);
  if (days < 0) {
    return days === -1 ? "seit gestern überfällig" : `seit ${-days} Tagen überfällig`;
  }
  if (days <= 7) {
    return days === 0 ? "heute fällig" : days === 1 ? "morgen fällig" : `in ${days} Tagen fällig`;
  }
  return `fällig am ${formatDate(dueDate)}`;
}
