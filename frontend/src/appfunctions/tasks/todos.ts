import type { MyTask, TaskPriority } from "../../api/gen";
import { byDueDate, type Todo } from "../../shared/todo";
import { cardLink } from "./cardLink";
import { isClosed } from "./labels";

export const priorityRank: Record<TaskPriority, number> = { very_important: 0, important: 1, normal: 2 };

/** The next due date, if it is not that of the task itself but of a step. */
export const stepDue = (t: MyTask) => (t.nextDue !== t.dueDate ? t.nextDue : undefined);

/** Names that step, or its date would pass for that of the task. */
export const stepDueNote = (t: MyTask) => {
  const step = stepDue(t) && t.ownSteps.find((s) => s.dueDate === t.nextDue);
  return step ? [`Teilschritt „${step.title}“`] : [];
};

export function taskTodos(tasks: MyTask[], showClub: boolean, today: string): { now: Todo[]; waiting: Todo[] } {
  const now: Todo[] = [];
  const waiting: Todo[] = [];
  const current = tasks
    .filter((t) => t.status !== "idea" && !isClosed(t.status))
    .sort((a, b) => byDueDate({ dueDate: a.nextDue }, { dueDate: b.nextDue }) || priorityRank[a.priority] - priorityRank[b.priority]);
  for (const t of current) {
    // Own steps are to do even while the task as a whole waits.
    const onHold = t.status === "waiting" && t.role !== "step";
    const chase = onHold && !!t.nextDue && t.nextDue <= today;
    (onHold && !chase ? waiting : now).push({
      key: t.id,
      to: cardLink(t.tenant.id, t.id),
      title: t.title,
      dueDate: t.nextDue,
      isPrivate: t.private,
      notes: [
        // The others see their steps with the dates below.
        ...(t.role === "responsible" ? stepDueNote(t) : []),
        ...(showClub && !t.private ? [t.tenant.name] : []),
        ...(onHold && t.waitingFor ? [`${t.dueDate && t.dueDate <= today ? "nachhaken bei" : "wartet auf"} ${t.waitingFor}`] : []),
        ...(t.role === "deputy" ? ["Vertretung"] : []),
      ],
      steps: t.role === "responsible" ? [] : t.ownSteps,
    });
  }
  return { now, waiting };
}
