import { notifyManager, useMutation, useQueryClient, type FetchQueryOptions, type Mutation, type MutationFunctionContext, type QueryClient, type QueryKey, type UseMutationOptions } from "@tanstack/react-query";
import { useRef, useState, type SyntheticEvent } from "react";

import { hasErrorCode } from "../../api/errors";
import { updateTask, type Task, type TaskDetail, type TaskOfficeOption, type TaskPriority, type TaskStatus, type UpdateTaskRequest } from "../../api/gen";
import { getTaskOptions, getTaskQueryKey, listTaskLabelsQueryKey, listTaskOfficesOptions, updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { asksFirst, type AskedStatus } from "./columns";
import { storedPeople, type People } from "./people";
import { useTaskUpdates } from "./queries";
import { useTaskSpace } from "./space";
import type { StepChange } from "./steps";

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
    // Neither waits for the reload. The next change would have to wait as well, without a connection for good.
    onSuccess: (detail: TaskDetail, variables: { path: TaskPath }) => void onSuccess(detail, variables),
    onError: (error: unknown, variables: { path: TaskPath }) => {
      onFailed?.(error);
      void onError(error, variables);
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

/** Loads what is saved right now, for a change that is on its way. */
async function load<T, E, K extends QueryKey>(queryClient: QueryClient, query: FetchQueryOptions<T, E, T, K>) {
  // A request that is on its way already could have been answered before the latest change.
  await queryClient.cancelQueries({ queryKey: query.queryKey });
  // Without a connection it fails like the change itself. Paused queries only go on after all changes, so both would wait forever.
  return queryClient.fetchQuery({ ...query, staleTime: 0, networkMode: "always", retry: false });
}

export const loadTask = (queryClient: QueryClient, { tenantId, taskId }: TaskPath) => load(queryClient, getTaskOptions({ path: { tenantId, taskId } }));

// The key is the whole path, so a step in it would lead to an entry of its own that nobody updates.
const knownTask = (queryClient: QueryClient, { tenantId, taskId }: TaskPath) => queryClient.getQueryData<TaskDetail>(getTaskQueryKey({ path: { tenantId, taskId } }));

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
async function sendOnNewest(queryClient: QueryClient, path: TaskPath, send: (now: TaskDetail) => Promise<TaskDetail>) {
  let now = knownTask(queryClient, path) ?? (await loadTask(queryClient, path));
  for (let attempt = 1; ; attempt++) {
    try {
      return await send(now);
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

/** A change of the steps or the status. `bodyOf` builds it when it is its turn, because until then the task can have changed. Without a body everything is saved already. */
export function useTaskChange<V extends Versioned, E, Change>(
  taskId: string,
  { mutationFn }: UseMutationOptions<TaskDetail, E, V>,
  bodyOf: (change: Change, now: TaskDetail) => Omit<V["body"], "version"> | undefined,
  onFailed?: (error: unknown) => void,
) {
  const queryClient = useQueryClient();
  return useMutation<TaskDetail, unknown, Change & { path: V["path"] }>({
    ...useInTurn(taskId, onFailed),
    mutationFn: (change, context: MutationFunctionContext) =>
      sendOnNewest(queryClient, change.path, async (now) => {
        const body = bodyOf(change, now);
        return body ? mutationFn!({ path: change.path, body: { ...body, version: now.task.version } } as V, context) : now;
      }),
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

type StatusChange = {
  status: TaskStatus;
  /** What the person saw when choosing. */
  shown: Task;
  /** Own changes that were still on their way then. */
  ahead: Mutation[];
};

const statusOf = ({ status, waitingFor, waitingWhat }: Task) => [status, waitingFor, waitingWhat];

// Own changes move the status on: other choices, and the first tick, with which the server starts an open task.
const expected = ({ shown, ahead }: StatusChange) =>
  ahead.reduce((before, { state }) => {
    const { status, change } = (state.variables ?? {}) as Partial<StatusChange & StepChange>;
    const now = (state.data as TaskDetail | undefined)?.task;
    return now && (status || (change?.done && before.status === "open" && now.status === "in_progress")) ? now : before;
  }, shown);

export function useStatusChange(task: Task, onFailed?: (error: unknown) => void) {
  const { tenantId = "" } = useTaskSpace();
  const queryClient = useQueryClient();
  const path = { tenantId, taskId: task.id };
  const mutation = useTaskChange(
    task.id,
    updateTaskStatusMutation(),
    (change: StatusChange, now) => {
      const { status } = change;
      if (status === now.task.status && status !== "waiting") {
        return undefined;
      }
      if (!same(statusOf(now.task), statusOf(expected(change)))) {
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
  const look = () => ({ shown: knownTask(queryClient, path)?.task ?? task, ahead: queryClient.getMutationCache().findAll({ ...changesOf(task.id), status: "pending" }) });
  const seen = useRef<ReturnType<typeof look>>(undefined);
  // The press counts and not the click. It also leaves the field before, and saving that can load a newer status until the button is released.
  const press = ({ currentTarget, target }: SyntheticEvent) => {
    // Not in the menu or dialog that opens from there.
    if (currentTarget.contains(target as Node)) {
      seen.current = look();
    }
  };
  const choose = (status: TaskStatus) => {
    mutation.mutate({ path, status, ...(seen.current ?? look()) });
    seen.current = undefined;
  };
  return { ...mutation, choose, pressed: { onPointerDownCapture: press, onKeyDownCapture: press } };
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

function partsOf({ task, description }: TaskDetail, offices?: TaskOfficeOption[]): Parts {
  const { deputyId, ...inCharge } = storedPeople(task, offices);
  return { title: task.title, description, dueDate: task.dueDate, priority: task.priority, labelIds: task.labels.map((l) => l.id).sort(), areaId: task.area.id, inCharge, deputyId };
}

/** One field, or several that only make sense together. Shows the own input until it is saved. */
export function useField<K extends keyof Parts>(detail: TaskDetail, keys: K[], offices?: TaskOfficeOption[]) {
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
        let known: TaskOfficeOption[] | undefined;
        if (newest.task.officeInCharge && newest.task.deputy) {
          // Whether the deputy belongs to the office or to the task shows only in both together, and a change of the office leaves the version as it is.
          const { area } = newest.task;
          [current, known] = await Promise.all([loadTask(queryClient, path), load(queryClient, listTaskOfficesOptions({ path: { tenantId }, query: { areaId: area.id } }))]);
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
    onError: (error) => {
      if (keys.some((k) => k === "labelIds")) {
        // A label can have been merged or deleted meanwhile.
        void queryClient.invalidateQueries({ queryKey: listTaskLabelsQueryKey({ path: { tenantId } }) });
      }
      inTurn.onError(error, { path });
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
