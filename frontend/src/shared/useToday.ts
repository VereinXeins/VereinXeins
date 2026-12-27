import { useEffect, useState } from "react";

import { dayFromToday } from "./calendarDay";

// Renders again when the day changes, for pages that stay open overnight.
export function useToday(): string {
  const [today, setToday] = useState(() => dayFromToday(0));
  useEffect(() => {
    const timer = setInterval(() => setToday(dayFromToday(0)), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}
