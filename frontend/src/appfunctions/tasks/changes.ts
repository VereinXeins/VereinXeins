import { notifyManager, useMutation, useQueryClient, type MutationFunctionContext, type QueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { hasErrorCode } from "../../api/errors";
import { updateTask, type Office, type Task, type TaskDetail, type TaskPriority, type TaskStatus, type UpdateTaskRequest } from "../../api/gen";
import { getTaskOptions, listOfficesOptions, listTaskLabelsQueryKey, updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { asksFirst, type AskedStatus } from "./columns";
import { storedPeople, type People } from "./people";
import { useTaskUpdates } from "./queries";
import { useTaskSpace } from "./space";

type TaskPath = { tenantId: string; taskId: string };

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const changesOf = (taskId: string) => ({ predicate: ({ options }: { options: { scope?: { id: string } } }) => options.scope?.id === `task-${taskId}` });

/** Options of every change in the window of a card. The changes run one after the other. `onFailed` hears of each that fails, not only of the last. */
export function useInTurn(taskId: string, onFailed?: (error: unknown) => void) {
  const { onSuccess, onError } = useTaskUpdates();
  return {
    scope: { id: `task-${taskId}` },
    // Without a connection a change fails at once, instead of waiting unnoticed and holding up those behind it.
    networkMode: "always" as const,
    // Not awaited, so that the next change does not have to wait for the lists.
    onSuccess: (detail: TaskDetail, variables: { path: TaskPath }) => void onSuccess(detail, variables),
    onError: async (error: unknown, variables: { path: TaskPath }) => {
      onFailed?.(error);
      await onError(error, variables);
    },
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

// The key of the query is its whole path, so a step in it would lead to an entry of its own that nobody updates.
const taskQuery = ({ tenantId, taskId }: TaskPath) => getTaskOptions({ path: { tenantId, taskId } });

/** The task as it is saved right now. */
export async function loadTask(queryClient: QueryClient, path: TaskPath) {
  const query = taskQuery(path);
  // A request that is on its way already could have been answered before the latest change.
  await queryClient.cancelQueries(query);
  return queryClient.fetchQuery({ ...query, staleTime: 0 });
}

/** Someone else has changed the same thing since the person began. */
export class Overtaken extends Error {
  readonly code = "overtaken";
  readonly now: TaskDetail;
  constructor(now: TaskDetail) {
    super("Das hat inzwischen jemand anderes geändert. Bitte prüfe den neuen Stand.");
    this.now = now;
  }
}

// Sends a change built from the newest known state. If someone else has saved meanwhile, it loads that state and builds it again.
// `known` is the state of the first attempt.
async function sendOnNewest(queryClient: QueryClient, path: TaskPath, send: (now: TaskDetail, known: TaskDetail) => Promise<TaskDetail>) {
  const known = await queryClient.ensureQueryData(taskQuery(path));
  let now = known;
  for (let attempt = 1; ; attempt++) {
    try {
      return await send(now, known);
    } catch (error) {
      // Who may only tick off a step is refused because of its old title before the server looks at the version.
      if (!["outdated", "forbidden"].some((code) => hasErrorCode(error, code)) || attempt === 3) {
        throw error;
      }
      const before = now.task.version;
      now = await loadTask(queryClient, path);
      if (now.task.version === before) {
        throw error;
      }
    }
  }
}

type Versioned = { path: TaskPath; body: { version: number } };

/** A change of the steps or the status. `bodyOf` builds it when it is its turn, because until then the task can have changed. */
export function useTaskChange<V extends Versioned, E, Change>(
  taskId: string,
  { mutationFn }: UseMutationOptions<TaskDetail, E, V>,
  bodyOf: (change: Change, now: TaskDetail, known: TaskDetail) => Omit<V["body"], "version">,
  onFailed?: (error: unknown) => void,
) {
  const queryClient = useQueryClient();
  return useMutation<TaskDetail, unknown, Change & { path: V["path"] }>({
    ...useInTurn(taskId, onFailed),
    mutationFn: (change, context: MutationFunctionContext) =>
      sendOnNewest(queryClient, change.path, (now, known) => mutationFn!({ path: change.path, body: { ...bodyOf(change, now, known), version: now.task.version } } as V, context)),
  });
}

/** The status cannot be saved without an answer by the person. */
export class AsksFirst extends Error {
  readonly code = "asks_first";
  readonly task: Task;
  readonly status: AskedStatus;
  constructor(task: Task, status: AskedStatus) {
    super("Inzwischen ist wieder ein Teilschritt offen.");
    this.task = task;
    this.status = status;
  }
}

const statusOf = ({ task: { status, waitingFor, waitingWhat } }: TaskDetail) => [status, waitingFor, waitingWhat];

export const useStatusChange = (taskId: string, onFailed?: (error: unknown) => void) =>
  useTaskChange(
    taskId,
    updateTaskStatusMutation(),
    ({ status }: { status: TaskStatus }, now, known) => {
      if (!same(statusOf(now), statusOf(known))) {
        throw new Overtaken(now);
      }
      // A step ticked off just before counts.
      if (asksFirst(now.task, status)) {
        throw new AsksFirst(now.task, status);
      }
      return { status };
    },
    onFailed,
  );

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
      sendOnNewest(queryClient, path, async (newest) => {
        let current = newest;
        let known: Office[] | undefined;
        if (newest.task.officeInCharge && newest.task.deputy) {
          // Whether the deputy belongs to the office or to the task shows only in both together, and a change of the office leaves the version as it is.
          const { area } = newest.task;
          [current, known] = await Promise.all([loadTask(queryClient, path), queryClient.fetchQuery({ ...listOfficesOptions({ path: { tenantId, areaId: area.id } }), staleTime: 0 })]);
        }
        const { task } = current;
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
      const now = read(updated);
      base.current = { ...base.current, ...Object.fromEntries(touched(value).map((k) => [k, now[k]])) };
      // Both at once, or either the old state or the input would show for a moment next to the new one.
      notifyManager.batch(() => {
        inTurn.onSuccess(updated, { path });
        notifyManager.schedule(() => setDraft((d) => (same(d, value) ? undefined : d)));
      });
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
