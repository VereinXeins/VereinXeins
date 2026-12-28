import type { Department, ProcessRunState, ProcessStepLight, UserRef } from "../api/gen";
import { departmentLabel } from "../shared/format";

export const runStateLabel: Record<ProcessRunState, string> = { running: "Läuft", completed: "Abgeschlossen", cancelled: "Abgebrochen" };

export const lightLabel: Record<ProcessStepLight, string> = { red: "Von Hand", yellow: "Prüfen oder entscheiden", green: "Später automatisch" };

// Steps without a department belong to the person responsible for the run.
export const assignee = (department: Department | undefined, responsible: UserRef) => (department ? departmentLabel[department] : responsible.displayName);
