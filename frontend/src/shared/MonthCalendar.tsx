import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import List from "@mui/material/List";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { daysLeft, monthOf, shiftMonth, weeksOfMonth } from "./calendarDay";
import { formatLongDate } from "./format";
import { LinkRow } from "./LinkRow";
import type { LinkTarget } from "./linkTarget";
import { PrivateIcon } from "./PrivateIcon";
import { ShortList } from "./ShortList";
import { useToday } from "./useToday";

export type CalendarEntry = { key: string; day: string; title: string; text: string; to: LinkTarget; isPrivate?: boolean };

const upcomingShown = 4;
const weekdays = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const monthName = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });
const monthAndYear = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });

function dayLabel(day: string, today: string): string {
  const days = daysLeft(day);
  return `${days === 0 ? "Heute, " : days === 1 ? "Morgen, " : ""}${formatLongDate(day, today)}`;
}

// `emptyText` stands in for the upcoming entries, for example while they are still loading.
export function MonthCalendar({ entries, emptyText }: { entries: CalendarEntry[]; emptyText: string }) {
  const today = useToday();
  const [month, setMonth] = useState(monthOf(today));
  const [selected, setSelected] = useState<string | null>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);

  const onDay = (day: string) => entries.filter((e) => e.day === day);
  const selectedEntries = selected ? onDay(selected) : [];
  const upcoming = entries.filter((e) => e.day >= today).sort((a, b) => a.day.localeCompare(b.day));

  // Moves on to the list, which may be below the visible part of the page.
  const select = (day: string | null) => {
    flushSync(() => setSelected(day));
    listTitle.current?.focus();
  };

  const show = (next: string) => {
    setMonth(next);
    setSelected(null);
  };

  return (
    <Box sx={{ display: "grid", columnGap: 5, rowGap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1fr) minmax(0, 1fr)" } }}>
      <Box sx={{ display: { xs: "none", sm: "block" } }}>
        <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 1 }}>
          <MonthButton month={shiftMonth(month, -1)} label="Voriger Monat" onClick={show} startIcon={<ChevronLeftIcon />} />
          <Typography component="h3" aria-live="polite" sx={{ fontSize: "1.125rem", fontWeight: 600 }}>
            {monthAndYear.format(new Date(month))}
          </Typography>
          <MonthButton month={shiftMonth(month, 1)} label="Nächster Monat" onClick={show} endIcon={<ChevronRightIcon />} />
        </Stack>
        <Box component="table" aria-label={`Kalender ${monthAndYear.format(new Date(month))}`} sx={{ width: "100%", tableLayout: "fixed", borderSpacing: 4 }}>
          <thead>
            <tr>
              {weekdays.map((name) => (
                <Typography key={name} component="th" scope="col" aria-label={name} color="textSecondary" sx={{ fontWeight: 600, pb: 0.5 }}>
                  {name.slice(0, 2)}
                </Typography>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeksOfMonth(month).map((week, i) => (
              <tr key={i}>
                {week.map((day, weekday) => (
                  <Box component="td" key={weekday} aria-current={day === today ? "date" : undefined} sx={{ p: 0, height: 56, textAlign: "center" }}>
                    {day && <Day day={day} today={today} count={onDay(day).length} selected={day === selected} onSelect={select} />}
                  </Box>
                ))}
              </tr>
            ))}
          </tbody>
        </Box>
        <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1.5, mt: 1.5 }}>
          <Typography color="textSecondary" sx={{ flexGrow: 1 }}>
            An den golden umrandeten Tagen steht etwas an. Tippe oder klicke darauf, um es zu sehen.
          </Typography>
          {month !== monthOf(today) && (
            <Button variant="outlined" onClick={() => show(monthOf(today))}>
              Zurück zu heute
            </Button>
          )}
        </Stack>
      </Box>

      <div>
        <Typography ref={listTitle} component="h3" tabIndex={-1} sx={{ scrollMarginTop: 80, fontSize: "1.125rem", fontWeight: 600, mb: 1, outline: 0 }}>
          {selected && selectedEntries.length > 0 ? dayLabel(selected, today) : "Als Nächstes"}
        </Typography>
        {selectedEntries.length > 0 ? (
          <>
            <List disablePadding sx={{ mx: -1.5 }}>
              {selectedEntries.map((e) => (
                <EntryRow key={e.key} entry={e} />
              ))}
            </List>
            <Button
              variant="outlined"
              size="large"
              startIcon={<ArrowBackIcon />}
              sx={{ mt: 2 }}
              onClick={() => select(null)}
            >
              Zeigen, was als Nächstes kommt
            </Button>
          </>
        ) : upcoming.length > 0 ? (
          <ShortList shown={upcomingShown} moreLabel={`Alle ${upcoming.length} anzeigen`}>
            {upcoming.map((e) => (
              <EntryRow key={e.key} entry={e} date={dayLabel(e.day, today)} />
            ))}
          </ShortList>
        ) : (
          <Typography color="textSecondary">{emptyText}</Typography>
        )}
      </div>
    </Box>
  );
}

type MonthButtonProps = { month: string; label: string; onClick: (month: string) => void; startIcon?: ReactNode; endIcon?: ReactNode };

function MonthButton({ month, label, onClick, ...icons }: MonthButtonProps) {
  const name = monthName.format(new Date(month));
  return (
    <Button size="large" aria-label={`${label}: ${name}`} onClick={() => onClick(month)} {...icons}>
      {name}
    </Button>
  );
}

function EntryRow({ entry, date }: { entry: CalendarEntry; date?: string }) {
  return (
    <LinkRow to={entry.to} title={entry.title} icon={entry.isPrivate && <PrivateIcon />}>
      {date && <Typography>{date}</Typography>}
      <Typography color="textSecondary">{entry.text}</Typography>
    </LinkRow>
  );
}

type DayProps = { day: string; today: string; count: number; selected: boolean; onSelect: (day: string) => void };

// Only days with entries are buttons, so that what looks clickable also does something.
function Day({ day, today, count, selected, onSelect }: DayProps) {
  const number = (
    <>
      <span>{Number(day.slice(8))}</span>
      {day === today && (
        <Typography component="span" sx={{ fontSize: "0.8rem", lineHeight: 1.1 }}>
          heute
        </Typography>
      )}
    </>
  );
  const box = {
    border: 2,
    borderColor: count > 0 ? "meter" : "transparent",
    bgcolor: day === today ? "action.selected" : "transparent",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    width: "100%",
    height: "100%",
    fontSize: "1.125rem",
    borderRadius: "10px",
  };
  if (count === 0) {
    return <Box sx={box}>{number}</Box>;
  }
  return (
    <ButtonBase
      aria-label={`${dayLabel(day, today)}: ${count === 1 ? "1 Eintrag" : `${count} Einträge`}`}
      aria-pressed={selected}
      onClick={() => onSelect(day)}
      sx={{
        ...box,
        fontWeight: 700,
        bgcolor: selected ? "secondary.main" : "highlight",
        color: selected ? "secondary.contrastText" : "text.primary",
        "&:hover": { borderColor: "text.primary" },
        "&.Mui-focusVisible": { outline: 3, outlineColor: "text.primary", outlineOffset: 2 },
      }}
    >
      {number}
    </ButtonBase>
  );
}
