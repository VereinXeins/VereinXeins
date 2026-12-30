import type { MyTask, TaskPriority } from "../../api/gen";
import { byDueDate, type Todo } from "../../shared/todo";
import { myTaskPath } from "./access";
import { isClosed } from "./labels";

const rank: Record<TaskPriority, number> = { very_important: 0, important: 1, normal: 2 };

export function taskTodos(tasks: MyTask[], showClub: boolean, today: string): { now: Todo[]; waiting: Todo[] } {
  const now: Todo[] = [];
  const waiting: Todo[] = [];
  const current = tasks
    .filter((t) => t.status !== "idea" && !isClosed(t.status))
    .sort((a, b) => byDueDate({ dueDate: a.nextDue }, { dueDate: b.nextDue }) || rank[a.priority] - rank[b.priority]);
  for (const t of current) {
    // Own steps are to do even while the task as a whole waits.
    const onHold = t.status === "waiting" && t.role !== "step";
    const chase = onHold && !!t.nextDue && t.nextDue <= today;
    (onHold && !chase ? waiting : now).push({
      key: t.id,
      to: myTaskPath(t),
      title: t.title,
      dueDate: t.nextDue,
      isPrivate: t.private,
      notes: [
        ...(showClub && !t.private ? [t.tenant.name] : []),
        ...(onHold && t.waitingFor ? [`${t.dueDate && t.dueDate <= today ? "nachhaken bei" : "wartet auf"} ${t.waitingFor}`] : []),
        ...(t.role === "deputy" ? ["Vertretung"] : []),
      ],
      steps: t.role === "responsible" ? [] : t.ownSteps,
    });
  }
  return { now, waiting };
}
