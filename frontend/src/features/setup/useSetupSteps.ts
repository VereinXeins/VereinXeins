import { useQueries, useQuery } from "@tanstack/react-query";

import type { SetupStep } from "../../api/gen";
import { listAreasOptions, listDepartmentPermissionsOptions, listMembersOptions, listOfficesOptions, listPermissionsOptions, listTenantChannelsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../auth/session";
import { matchesStandard } from "../departments/suggestions";
import { canSeeMembers } from "../members/access";
import { standardDepartmentLabel } from "../../shared/format";

export type StepState = "done" | "skipped" | "open";

export type SetupStepInfo = { key: SetupStep; title: string; text: string; state: StepState };

export const stepStateLabel: Record<StepState, string> = { done: "Erledigt", skipped: "Übersprungen", open: "Noch offen" };

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

// Whether a step is done follows from the data, no matter where in the app it was entered.
export function useSetupSteps() {
  const tenant = useTenant();
  const path = { tenantId: tenant.id };
  const areas = useQuery(listAreasOptions({ path }));
  const activeAreas = areas.data?.filter((a) => a.active) ?? [];
  const officeQueries = useQueries({ queries: activeAreas.map((a) => listOfficesOptions({ path: { ...path, areaId: a.id } })) });
  const seesMembers = canSeeMembers(tenant);
  const members = useQuery({ ...listMembersOptions({ path }), enabled: seesMembers });
  const channels = useQuery(listTenantChannelsOptions({ path }));

  const catalog = useQuery(listPermissionsOptions({ path }));
  const grants = useQuery(listDepartmentPermissionsOptions({ path }));

  const queries = [areas, ...(seesMembers ? [members] : []), channels, catalog, grants, ...officeQueries];
  const offices = officeQueries.flatMap((q) => q.data ?? []);
  const filled = offices.filter((o) => o.holder).length;
  const activeMembers = members.data?.filter((m) => m.active).length ?? 0;
  const usedChannels = channels.data?.filter((c) => c.used).length ?? 0;

  // Own departments have no standard to differ from.
  const adjusted = (grants.data ?? []).filter((g) => g.department in standardDepartmentLabel && !matchesStandard(catalog.data ?? [], g.department, g.permissions)).length;

  const keptStandard = tenant.setup?.skippedSteps.includes("permissions") ?? false;

  const step = (key: SetupStep, title: string, done: boolean, text: string): SetupStepInfo => {
    const skipped = tenant.setup?.skippedSteps.includes(key);
    return { key, title, text, state: done ? "done" : skipped ? "skipped" : "open" };
  };
  const steps = [
    step("areas", "Verein und Bereiche", activeAreas.length > 0, activeAreas.length === 0 ? "Noch kein Bereich" : count(activeAreas.length, "Bereich", "Bereiche")),
    step("people", "Personen und Ämter", filled > 0, offices.length === 0 ? "Noch kein Amt" : `${filled} von ${count(offices.length, "Amt", "Ämtern")} besetzt`),
    step("members", "Mitglieder", activeMembers > 0, !seesMembers ? "Nur mit dem Recht „Mitglieder lesen“ zu sehen" : activeMembers === 0 ? "Noch keine Mitglieder" : count(activeMembers, "Mitglied", "Mitglieder")),
    step("channels", "Kanäle", usedChannels > 0, usedChannels === 0 ? "Noch kein Kanal" : count(usedChannels, "Kanal", "Kanäle")),
    // Keeping our standard is a decision, not something left out: once confirmed, the step is done.
    step("permissions", "Ressorts & Rechte", adjusted > 0 || keptStandard, adjusted === 0 ? "Unser Standard gilt" : `${count(adjusted, "Ressort", "Ressorts")} angepasst`),
  ];

  return {
    steps,
    settled: steps.filter((s) => s.state !== "open").length,
    isPending: queries.some((q) => q.isPending),
    isLoaded: queries.every((q) => q.data !== undefined),
    error: queries.find((q) => q.error)?.error,
  };
}
