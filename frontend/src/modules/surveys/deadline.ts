const berlinDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });

export const defaultDays = 14;
export const minMandatoryDays = 8;

// Returns the calendar day in Germany as YYYY-MM-DD.
export function dayFromToday(days: number, now = new Date()): string {
  const day = new Date(`${berlinDay.format(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
