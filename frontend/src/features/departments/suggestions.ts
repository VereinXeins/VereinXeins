import type { Department, PermissionInfo } from "../../api/gen";

export type Suggestion = "collaboration" | "lead" | "standard" | "none";

export const suggestionLabel: Record<Suggestion, string> = {
  collaboration: "Mitarbeit",
  lead: "Leitung",
  standard: "Wie ein Standardressort",
  none: "Ohne Rechte",
};

export const suggestionHint: Record<Suggestion, string> = {
  collaboration: "Lesen, Aufgaben und Umfragen.",
  lead: "Wie Mitarbeit, dazu alles Verwaltende.",
  standard: "Dieselben Rechte, die ein Standardressort nach unserem Standard hat.",
  none: "Ihr hakt selbst an, was das Ressort darf.",
};

export const standardOf = (catalog: PermissionInfo[], department: Department) => catalog.filter((p) => p.standard.includes(department)).map((p) => p.key);

export function suggestionPermissions(catalog: PermissionInfo[], suggestion: Suggestion, like?: Department): string[] {
  switch (suggestion) {
    case "collaboration":
      return catalog.filter((p) => p.collaboration).map((p) => p.key);
    case "lead":
      return catalog.filter((p) => p.collaboration || p.administration).map((p) => p.key);
    case "standard":
      return like ? standardOf(catalog, like) : [];
    case "none":
      return [];
  }
}

/** In the order of the catalogue, so the same choice is always sent the same way. */
export const inCatalogOrder = (catalog: PermissionInfo[], keys: string[]) => catalog.filter((p) => keys.includes(p.key)).map((p) => p.key);

export function matchesStandard(catalog: PermissionInfo[], department: Department, permissions: string[]) {
  const standard = standardOf(catalog, department);
  return standard.length === permissions.length && standard.every((k) => permissions.includes(k));
}
