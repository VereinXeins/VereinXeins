import type { Department, MyProcessStep, ProcessRunState, ProcessStepLight, UserRef } from "../api/gen";
import { standardDepartmentLabel } from "../shared/format";

// Processes only name standard departments.
const departmentLabel = (d: Department) => standardDepartmentLabel[d] ?? "Unbekanntes Ressort";

export const runStateLabel: Record<ProcessRunState, string> = { running: "Läuft", completed: "Abgeschlossen", cancelled: "Abgebrochen" };

export const lightLabel: Record<ProcessStepLight, string> = { red: "Von Hand", yellow: "Prüfen oder entscheiden", green: "Später automatisch" };

// Steps without a department belong to the person responsible for the run.
export const assignee = (department: Department | undefined, responsible: UserRef) => (department ? departmentLabel(department) : responsible.displayName);

// Says why a step is on somebody's list. Unclaimed steps are on the list of everyone in the department.
export function stepReason({ claimed, department }: Pick<MyProcessStep, "claimed" | "department">): string {
  if (claimed) {
    return "von dir übernommen";
  }
  return department ? `für das Ressort ${departmentLabel(department)}` : "du bist verantwortlich";
}
