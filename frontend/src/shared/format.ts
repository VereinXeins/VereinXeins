import type { Department, TenantKind, Role } from "../api/gen";

export const roleLabel: Record<Role, string> = {
  admin: "Admin",
  contributor: "Zuarbeit",
};

export const departmentLabel: Record<Department, string> = {
  board: "Vorstand",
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

export const tenantKindLabel: Record<TenantKind, string> = {
  club: "Verein",
  district: "Bezirk",
};

const dateTime = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function formatDateTime(iso: string | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : "–";
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
