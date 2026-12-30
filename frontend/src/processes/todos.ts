import type { MyProcessStep } from "../api/gen";
import { isOverdue } from "../appfunctions/tasks/labels";
import type { CalendarEntry } from "../shared/MonthCalendar";
import type { Todo } from "../shared/todo";
import { runPath } from "./access";
import { stepReason } from "./labels";

export const stepTodos = (steps: MyProcessStep[], showClub: boolean): Todo[] =>
  steps.map((s) => ({ key: s.id, to: runPath(s), title: s.title, dueDate: s.dueDate, notes: [s.runTitle, ...(showClub ? [s.tenant.name] : []), stepReason(s)] }));

export function stepEntries(steps: MyProcessStep[], showClub: boolean): CalendarEntry[] {
  return steps.flatMap((s) =>
    s.dueDate
      ? [{ key: s.id, day: s.dueDate, title: s.title, text: `${s.runTitle}${isOverdue({ status: "open", dueDate: s.dueDate }) ? ", überfällig" : ""}${showClub ? ` · ${s.tenant.name}` : ""}`, to: runPath(s) }]
      : [],
  );
}
