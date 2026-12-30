import type { TaskDetail, TaskStep, TaskStepAssignment } from "../../api/gen";
import type { Assignee } from "./AssigneeSelect";
import { Overtaken, same } from "./changes";

/** What can be changed about a step, in the units that are compared with changes by others. */
export type StepParts = { title: string; assignee: Assignee; dueDate: string };

export type StepChange = { from: TaskStep; change: Partial<StepParts> & { done?: boolean } };

// With an office, the person the API names is today's holder and not what is stored.
export const stepParts = ({ title, office, responsible, dueDate }: TaskStep): StepParts => ({
  title,
  assignee: office ? { kind: "office", id: office.id } : responsible && { kind: "person", id: responsible.id },
  dueDate: dueDate ?? "",
});

/** The request for a change of a step that was shown as `from`. Whatever the person has not touched stays as it is saved by now. None if somebody else was faster with the same. */
export function stepBody({ from, change: { done, ...change } }: StepChange, now: TaskDetail) {
  // For a deleted one the server has its own message.
  const step = now.steps.find((s) => s.id === from.id) ?? from;
  const saved = stepParts(step);
  const shown = stepParts(from);
  const touched = Object.keys(change) as (keyof StepParts)[];
  if (touched.some((k) => !same(saved[k], shown[k]) && !same(saved[k], change[k]))) {
    throw new Overtaken(now);
  }
  if (touched.every((k) => same(saved[k], change[k])) && (done ?? step.done) === step.done) {
    return undefined;
  }
  const { title, assignee, dueDate } = { ...saved, ...change };
  const assignment: TaskStepAssignment = {
    ...(assignee && (assignee.kind === "office" ? { officeId: assignee.id } : { responsibleId: assignee.id })),
    dueDate: dueDate || undefined,
  };
  // Without an assignment the server keeps the person and the due date.
  return { title, done: done ?? step.done, ...(touched.some((k) => k !== "title") && { assignment }) };
}
