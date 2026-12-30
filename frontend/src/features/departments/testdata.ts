import type { PermissionInfo } from "../../api/gen";

const right = (key: string, name: string, group: string, standard: string[], kind: "administration" | "collaboration"): PermissionInfo => ({
  key,
  name,
  group,
  description: `Erklärung zu ${name}`,
  standard,
  administration: kind === "administration",
  collaboration: kind === "collaboration",
});

export const catalog: PermissionInfo[] = [
  right("members.read", "Mitglieder lesen", "Mitglieder", ["board", "youth"], "collaboration"),
  right("members.manage", "Mitglieder verwalten", "Mitglieder", ["board"], "administration"),
  right("audit.read", "Protokoll lesen", "Protokoll", ["board"], "administration"),
];
