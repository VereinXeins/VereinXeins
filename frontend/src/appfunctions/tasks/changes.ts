import { notifyManager, useMutation, useQueryClient, type MutationFunctionContext, type QueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { hasErrorCode } from "../../api/errors";
import { updateTask, type Office, type TaskDetail, type TaskPriority, type UpdateTaskRequest } from "../../api/gen";
import { getTaskOptions, listOfficesOptions, listTaskLabelsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { storedPeople, type People } from "./people";
import { useTaskUpdates } from "./queries";
import { useTaskSpace } from "./space";

type TaskPath = { tenantId: string; taskId: string };

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const changesOf = (taskId: string) => ({ predicate: ({ options }: { options: { scope?: { id: string } } }) => options.scope?.id === `task-${taskId}` });

/** Options of every change in the window of a card. The changes run one after the other. */
export function useInTurn(taskId: string) {
  const { onSuccess, onError } = useTaskUpdates();
  return {
    scope: { id: `task-${taskId}` },
    // Without a connection a change fails at once, instead of waiting unnoticed and holding up those behind it.
    networkMode: "always" as const,
    // Not awaited, so that the next change does not have to wait for the lists.
    onSuccess: (detail: TaskDetail, variables: { path: TaskPath }) => void onSuccess(detail, variables),
    onError,
  };
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Waits until no change of the task is on its way any more, but not longer than `patience` milliseconds. */
export async function settled(queryClient: QueryClient, taskId: string, patience = Infinity) {
  const until = Date.now() + patience;
  while (queryClient.isMutating(changesOf(taskId)) > 0 && Date.now() < until) {
    await pause();
    if (queryClient.isMutating(changesOf(taskId)) === 0) {
      // The fields hear of it a moment later.
      await pause();
    }
  }
}

// Sends a change on top of the newest known state. If someone else has saved meanwhile, it loads that state and sends again.
async function sendOnNewest(queryClient: QueryClient, path: TaskPath, send: (current: TaskDetail) => Promise<TaskDetail>, untouched: (before: TaskDetail, now: TaskDetail) => boolean = () => true) {
  const query = getTaskOptions({ path });
  let current = await queryClient.ensureQueryData(query);
  for (let attempt = 1; ; attempt++) {
    try {
      return await send(current);
    } catch (error) {
      if (!hasErrorCode(error, "outdated") || attempt === 3) {
        throw error;
      }
      const now = await queryClient.fetchQuery({ ...query, staleTime: 0 });
      if (!untouched(current, now)) {
        throw error;
      }
      current = now;
    }
  }
}

type Versioned = { path: TaskPath; body: { version: number } };
type WithoutVersion<V extends Versioned> = Omit<V, "body"> & { body: Omit<V["body"], "version"> };

/** A change of the steps or the status. `part` is what nobody else may have changed since it was shown. */
export function useTaskChange<V extends Versioned, E>(taskId: string, { mutationFn }: UseMutationOptions<TaskDetail, E, V>, part: (detail: TaskDetail) => unknown) {
  const queryClient = useQueryClient();
  return useMutation<TaskDetail, E, WithoutVersion<V>>({
    ...useInTurn(taskId),
    mutationFn: (variables, context: MutationFunctionContext) =>
      sendOnNewest(
        queryClient,
        variables.path,
        ({ task }) => mutationFn!({ ...variables, body: { ...variables.body, version: task.version } } as unknown as V, context),
        (before, now) => same(part(before), part(now)),
      ),
  });
}

/** What can be changed in the window, in the units that are compared with changes by others. */
export type Parts = {
  title: string;
  description: string;
  dueDate?: string;
  priority: TaskPriority;
  labelIds: string[];
  areaId: number;
  inCharge: Omit<People, "deputyId">;
  deputyId?: number;
};

function partsOf({ task, description }: TaskDetail, offices?: Office[]): Parts {
  const { deputyId, ...inCharge } = storedPeople(task, offices);
  return { title: task.title, description, dueDate: task.dueDate, priority: task.priority, labelIds: task.labels.map((l) => l.id).sort(), areaId: task.area.id, inCharge, deputyId };
}

/** Someone else has changed the same thing since the person began. */
export class Overtaken extends Error {
  readonly now: TaskDetail;
  constructor(now: TaskDetail) {
    super("overtaken");
    this.now = now;
  }
}

/** One field, or several that only make sense together. Shows the own input until it is saved. */
export function useField<K extends keyof Parts>(detail: TaskDetail, keys: K[], offices?: Office[]) {
  type Value = Pick<Parts, K>;
  const { tenantId = "", isPrivate } = useTaskSpace();
  const queryClient = useQueryClient();
  const path = { tenantId, taskId: detail.task.id };
  const inTurn = useInTurn(detail.task.id);

  const read = (from: TaskDetail, known = offices) => {
    const parts = partsOf(from, known);
    return Object.fromEntries(keys.map((k) => [k, parts[k]])) as Value;
  };
  const saved = read(detail);
  const [draft, setDraft] = useState<Value>();
  // What was saved when the person began. Own changes move it on, so that only those by others count as overtaking.
  const base = useRef(saved);
  const touched = (value: Value) => keys.filter((k) => !same(value[k], base.current[k]));

  const mutation = useMutation<TaskDetail, unknown, Value>({
    ...inTurn,
    mutationFn: (value) =>
      sendOnNewest(queryClient, path, async (current) => {
        const { task } = current;
        const known = task.officeInCharge && task.deputy ? await queryClient.ensureQueryData(listOfficesOptions({ path: { tenantId, areaId: task.area.id } })) : undefined;
        const now = partsOf(current, known);
        const changed = touched(value);
        if (changed.length === 0) {
          return current;
        }
        if (changed.some((k) => !same(now[k], base.current[k]) && !same(now[k], value[k]))) {
          throw new Overtaken(current);
        }
        const { areaId, inCharge, deputyId, labelIds, ...rest } = { ...now, ...Object.fromEntries(changed.map((k) => [k, value[k]])) } as Parts;
        const body: UpdateTaskRequest = {
          ...rest,
          ...(!isPrivate && { areaId, ...inCharge, deputyId }),
          // Left out, the stored labels stay.
          labelIds: changed.some((k) => k === "labelIds") ? labelIds : undefined,
          version: task.version,
        };
        const { data } = await updateTask({ path, body, throwOnError: true });
        return data;
      }),
    onSuccess: (updated, value) => {
      inTurn.onSuccess(updated, { path });
      const now = read(updated);
      base.current = { ...base.current, ...Object.fromEntries(touched(value).map((k) => [k, now[k]])) };
      // Behind the message about the new state, or the old one would flash up in between.
      notifyManager.schedule(() => setDraft((d) => (same(d, value) ? undefined : d)));
    },
    onError: async (error) => {
      if (keys.some((k) => k === "labelIds")) {
        // A label can have been merged or deleted meanwhile.
        void queryClient.invalidateQueries({ queryKey: listTaskLabelsQueryKey({ path: { tenantId } }) });
      }
      await inTurn.onError(error, { path });
    },
  });

  const begin = () => {
    if (!draft && !mutation.isPending) {
      base.current = saved;
    }
  };
  const discard = () => {
    setDraft(undefined);
    mutation.reset();
  };

  /** Keeps the input without saving it. */
  const edit = (change: Partial<Value>) => {
    begin();
    const next = { ...(draft ?? saved), ...change };
    setDraft(same(next, saved) && !mutation.isPending ? undefined : next);
  };
  const save = (change: Partial<Value> = {}) => {
    begin();
    const next = { ...(draft ?? saved), ...change };
    if (same(next, saved) && !mutation.isPending) {
      discard();
      return;
    }
    setDraft(next);
    mutation.mutate(next);
  };
  /** Saves when the field is left, unless this input is on its way already or has just failed. */
  const leave = (change: Partial<Value> = {}) => {
    const next = { ...draft, ...change };
    if (draft && !((mutation.isPending || mutation.isError) && same(mutation.variables, next))) {
      save(change);
    }
  };
  const replace = (change: Partial<Value> = {}) => {
    if (draft && mutation.error instanceof Overtaken) {
      base.current = read(mutation.error.now);
      const next = { ...draft, ...change };
      setDraft(next);
      mutation.mutate(next);
    }
  };

  return { value: draft ?? saved, changed: draft !== undefined, error: mutation.error, isPending: mutation.isPending, edit, save, leave, replace, discard };
}
