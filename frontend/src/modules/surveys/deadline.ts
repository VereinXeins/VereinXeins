const berlinDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });

export const defaultDays = 14;
export const minMandatoryDays = 8;

// Returns the calendar day in Germany as YYYY-MM-DD.
export function dayFromToday(days: number, now = new Date()): string {
  const day = new Date(`${berlinDay.format(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function daysLeft(deadline: string, now = new Date()): number {
  return Math.round((Date.parse(deadline) - Date.parse(dayFromToday(0, now))) / 86_400_000);
}

export function daysLeftLabel(deadline: string, now = new Date()): string {
  const days = daysLeft(deadline, now);
  if (days < 0) {
    return "Frist abgelaufen";
  }
  return days === 0 ? "endet heute" : days === 1 ? "noch 1 Tag" : `noch ${days} Tage`;
}
