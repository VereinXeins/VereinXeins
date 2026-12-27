import type { Survey, Tenant } from "../../api/gen";
import type { CalendarEntry } from "../../shared/MonthCalendar";
import { daysLeft } from "./deadline";

export function surveyEntries(tenant: Tenant, surveys: Survey[], showClub: boolean): CalendarEntry[] {
  return surveys.flatMap((s) =>
    s.deadline
      ? [
          {
            key: s.id,
            day: s.deadline,
            title: s.name,
            text: `${daysLeft(s.deadline) < 0 ? "Umfrage ist beendet" : "Umfrage, letzter Tag für Antworten"}${showClub ? ` · ${tenant.name}` : ""}`,
            to: `/vereine/${tenant.id}/umfragen/${s.id}`,
          },
        ]
      : [],
  );
}
