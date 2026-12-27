import type { MyTask } from "../../api/gen";
import type { CalendarEntry } from "../../shared/MonthCalendar";
import { taskPath } from "./access";
import { isOverdue } from "./labels";

export function taskEntries(tasks: MyTask[], showClub: boolean): CalendarEntry[] {
  return tasks.flatMap((t) =>
    t.dueDate
      ? [{ key: t.id, day: t.dueDate, title: t.title, text: `Aufgabe${isOverdue(t) ? ", überfällig" : ""}${showClub ? ` · ${t.tenant.name}` : ""}`, to: taskPath(t) }]
      : [],
  );
}
