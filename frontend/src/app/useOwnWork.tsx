import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { dataWhileAllowed } from "../api/errors";
import { listMyProcessStepsOptions, listTasksOptions } from "../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../features/auth/session";
import { canSeeTasks, isMine } from "../appfunctions/tasks/access";
import { TaskRow } from "../appfunctions/tasks/TaskList";
import { canSeeProcesses } from "../processes/access";
import { StepRow } from "../processes/StepRow";
import { byDueDate } from "../shared/todo";

type OwnWork = { dueDate?: string; row: ReactNode };

/** Tasks and process steps of the person in the current club, by due date. */
export function useOwnWork() {
  const me = useMe();
  const tenant = useTenant();
  const seesTasks = canSeeTasks(tenant);
  const seesSteps = canSeeProcesses(tenant);
  const tasks = useQuery({ ...listTasksOptions({ path: { tenantId: tenant.id } }), enabled: seesTasks });
  const steps = useQuery({ ...listMyProcessStepsOptions(), enabled: seesSteps });
  const sources = [...(seesTasks ? [tasks] : []), ...(seesSteps ? [steps] : [])];

  const ownTasks = (seesTasks && dataWhileAllowed(tasks)?.filter((t) => isMine(t, me.user.id))) || [];
  const ownSteps = (seesSteps && dataWhileAllowed(steps)?.filter((s) => s.tenant.id === tenant.id)) || [];
  const work: OwnWork[] = [
    ...ownTasks.map((t) => ({ dueDate: t.dueDate, row: <TaskRow key={t.id} task={t} /> })),
    ...ownSteps.map((s) => ({ dueDate: s.dueDate, row: <StepRow key={s.id} step={s} /> })),
  ];

  return {
    rows: work.sort(byDueDate).map((w) => w.row),
    pending: sources.some((q) => q.isPending),
    error: sources.find((q) => q.error)?.error,
  };
}
