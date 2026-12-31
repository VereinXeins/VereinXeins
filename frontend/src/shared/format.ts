import type { MemberChannel, TargetGroup, Tenant, TenantKind } from "../api/gen";

// Names of the departments every tenant has. Own departments are named by the tenant, see useDepartments.
export const standardDepartmentLabel: Record<string, string | undefined> = {
  board: "Vorstandschaft",
  finance: "Finanzen",
  sports: "Sport",
  youth: "Jugend",
  events: "Veranstaltungen",
  work_duties: "Arbeitseinsätze",
  public_relations: "Öffentlichkeitsarbeit",
  membership: "Mitgliederverwaltung",
  facilities: "Infrastruktur & Material",
  sponsoring: "Sponsoring",
};

export const targetGroupLabel: Record<TargetGroup, string> = {
  active_child: "Aktive Kinder unter 14",
  active_youth: "Aktive Jugendliche",
  active_adult: "Aktive Erwachsene",
  hobby_player: "Hobbyspieler",
  passive: "Passive Mitglieder",
};

export const memberChannelLabel: Record<MemberChannel, string> = {
  email: "E-Mail",
  whatsapp: "WhatsApp",
  signal: "Signal",
  in_person: "Persönlich",
};

export const allTargetGroups = Object.keys(targetGroupLabel) as TargetGroup[];

export const tenantKindLabel: Record<TenantKind, string> = {
  club: "Verein",
  district: "Bezirk",
};

const dateTime = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function formatDateTime(iso: string | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : "–";
}

const date = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "UTC" });

// Takes a calendar day (YYYY-MM-DD), which must not shift with the time zone of the browser.
export function formatDate(day: string): string {
  return date.format(new Date(day));
}

const shortDay = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

// "Do 14.01."
export function formatShortDay(day: string, withYear: boolean): string {
  return `${shortDay.format(new Date(day)).replace(/\.?,/, "")}${withYear ? day.slice(0, 4) : ""}`;
}

const longDate = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const longDateWithYear = new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "UTC" });

// "Freitag, 8. Januar", with the year only when it is not the one of `today`.
export function formatLongDate(day: string, today: string): string {
  return (day.slice(0, 4) === today.slice(0, 4) ? longDate : longDateWithYear).format(new Date(day));
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** What kind of tenant it is and, for admins, that they are one. Everything else an account may do comes from its departments. */
export const membershipLabel = ({ kind, admin }: Pick<Tenant, "kind" | "admin">) => (admin ? `${tenantKindLabel[kind]} · Admin` : tenantKindLabel[kind]);
