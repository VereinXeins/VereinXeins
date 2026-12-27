import { dayFromToday, daysLeft } from "../../shared/calendarDay";

export { dayFromToday, daysLeft };

export const defaultDays = 14;
export const minMandatoryDays = 8;

export function daysLeftLabel(deadline: string, now = new Date()): string {
  const days = daysLeft(deadline, now);
  if (days < 0) {
    return "Frist abgelaufen";
  }
  return days === 0 ? "endet heute" : days === 1 ? "noch 1 Tag" : `noch ${days} Tage`;
}
