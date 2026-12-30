import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { dataWhileAllowed } from "../api/errors";
import { listMyProcessStepsOptions, listMyTasksOptions } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { TaskRow } from "../appfunctions/tasks/TaskList";
import { stepDue } from "../appfunctions/tasks/todos";
import { canSeeProcesses } from "../processes/access";
import { StepRow } from "../processes/StepRow";
import { byDueDate } from "../shared/todo";

type OwnWork = { dueDate?: string; row: ReactNode };

/** Tasks and process steps of the person in the current club, by due date. */
export function useOwnWork() {
  const tenant = useTenant();
  const seesTasks = canSeeTasks(tenant);
  const seesSteps = canSeeProcesses(tenant);
  const tasks = useQuery({ ...listMyTasksOptions(), enabled: seesTasks });
  const steps = useQuery({ ...listMyProcessStepsOptions(), enabled: seesSteps });
  const sources = [...(seesTasks ? [tasks] : []), ...(seesSteps ? [steps] : [])];

  const ownTasks = (seesTasks && dataWhileAllowed(tasks)?.filter((t) => t.tenant.id === tenant.id)) || [];
  const ownSteps = (seesSteps && dataWhileAllowed(steps)?.filter((s) => s.tenant.id === tenant.id)) || [];
  const work: OwnWork[] = [
    ...ownTasks.map((t) => {
      const notes = [
        t.role === "deputy" && "Vertretung",
        t.role === "step"
          ? `${t.ownSteps.length === 1 ? "Dein Teilschritt" : "Deine Teilschritte"}: ${t.ownSteps.map((s) => s.title).join(", ")}`
          : stepDue(t) && "Frist aus einem Teilschritt",
      ].filter(Boolean);
      return { dueDate: t.nextDue, row: <TaskRow key={t.id} task={{ ...t.task, dueDate: t.nextDue }} note={notes.join(" · ") || undefined} /> };
    }),
    ...ownSteps.map((s) => ({ dueDate: s.dueDate, row: <StepRow key={s.id} step={s} /> })),
  ];

  return {
    rows: work.sort(byDueDate).map((w) => w.row),
    pending: sources.some((q) => q.isPending),
    error: sources.find((q) => q.error)?.error,
  };
}
