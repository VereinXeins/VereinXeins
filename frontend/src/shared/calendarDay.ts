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

export const monthOf = (day: string) => day.slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const first = new Date(month);
  first.setUTCMonth(first.getUTCMonth() + by);
  return monthOf(first.toISOString());
}

// Returns the weeks of a month (YYYY-MM) from Monday to Sunday, with null for days of the neighbouring months.
export function weeksOfMonth(month: string): (string | null)[][] {
  const leading = (new Date(month).getUTCDay() + 6) % 7;
  const length = Math.round((Date.parse(shiftMonth(month, 1)) - Date.parse(month)) / 86_400_000);
  return Array.from({ length: Math.ceil((leading + length) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const date = week * 7 + weekday - leading + 1;
      return date >= 1 && date <= length ? `${month}-${String(date).padStart(2, "0")}` : null;
    }),
  );
}
