import type { MyTask } from "../../api/gen";
import type { CalendarEntry } from "../../shared/MonthCalendar";
import { cardLink } from "./cardLink";
import { isOverdue } from "./labels";

export function taskEntries(tasks: MyTask[], showClub: boolean): CalendarEntry[] {
  return tasks.flatMap((t) => {
    const entry = (key: string, day: string, title: string, text: string): CalendarEntry => ({
      key,
      day,
      title,
      text: `${text}${isOverdue({ status: t.status, dueDate: day }) ? ", überfällig" : ""}${showClub && !t.private ? ` · ${t.tenant.name}` : ""}`,
      to: cardLink(t.tenant.id, t.id),
      isPrivate: t.private,
    });
    const isStep = t.role === "step";
    return [
      // With only a step, the due date of the task is somebody else's, unless the step has none of its own.
      ...(!isStep && t.dueDate ? [entry(t.id, t.dueDate, t.title, "Aufgabe")] : []),
      ...t.ownSteps.flatMap((s) => {
        const day = s.dueDate ?? (isStep ? t.dueDate : undefined);
        return day ? [entry(s.id, day, s.title, `Teilschritt von „${t.title}“`)] : [];
      }),
    ];
  });
}
