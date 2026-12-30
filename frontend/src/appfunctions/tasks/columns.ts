import type { Task, TaskStatus } from "../../api/gen";

export const columns = ["idea", "open", "in_progress", "waiting", "done"] as const;

export type Column = (typeof columns)[number];

export const isColumn = (status: unknown): status is Column => columns.some((c) => c === status);

export type AskedStatus = "waiting" | "done" | "discarded";

// These changes need an answer before they are saved.
export const asksFirst = ({ stepsDone, stepsTotal }: Task, to: TaskStatus): to is AskedStatus =>
  to === "waiting" || to === "discarded" || (to === "done" && stepsDone < stepsTotal);
