const berlinDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });

// Returns the calendar day in Germany as YYYY-MM-DD.
export function dayFromToday(days: number, now = new Date()): string {
  const day = new Date(`${berlinDay.format(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function daysLeft(day: string, now = new Date()): number {
  return Math.round((Date.parse(day) - Date.parse(dayFromToday(0, now))) / 86_400_000);
}
