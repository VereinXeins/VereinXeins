import { mutationOptions, useQuery, useQueryClient } from "@tanstack/react-query";

import { hasErrorCode } from "../../api/errors";
import { createTask, type MyTask, type Task, type TaskDetail, type TaskInput, type TaskPlace, type UserRef } from "../../api/gen";
import { getTaskQueryKey, listMyTasksQueryKey, listTaskAssigneesOptions, listTaskLabelsQueryKey, listTaskOfficesOptions, listTasksQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { useTaskSpace } from "./space";

// Who can be chosen for a task or step of the area.
export function useAssigneeOptions(areaId: number | undefined) {
  const { tenantId = "" } = useTaskSpace();
  const enabled = areaId !== undefined && !!tenantId;
  const area = { path: { tenantId }, query: { areaId: areaId ?? 0 } };
  const offices = useQuery({ ...listTaskOfficesOptions(area), enabled });
  const assignees = useQuery({ ...listTaskAssigneesOptions(area), enabled });
  return { offices, assignees };
}

// Whoever was already chosen stays selectable without access, so that other fields can still be edited.
export function withFormer(people: UserRef[], before: UserRef | undefined): UserRef[] {
  return before && !people.some((p) => p.id === before.id) ? [...people, { id: before.id, displayName: `${before.displayName} (kein Zugang mehr)` }] : people;
}

// A label shows up on every task that carries it.
export function useReloadLabels() {
  const { tenantId = "" } = useTaskSpace();
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [listTaskLabelsQueryKey({ path: { tenantId } }), listTasksQueryKey({ path: { tenantId } }), [{ _id: "getTask" }], listMyTasksQueryKey()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

// The same as the server does: a place or a new status moves the card, everything else leaves it where it is.
function placed(tasks: Task[], task: Task, place?: TaskPlace): Task[] {
  const before = tasks.find((t) => t.id === task.id);
  if (!before || before.version > task.version || (!place && before.status === task.status)) {
    return tasks;
  }
  const others = tasks.filter((t) => t !== before);
  const above = others.findIndex((t) => t.id === place?.after && t.status === task.status);
  return others.toSpliced(!place?.after ? 0 : above < 0 ? others.length : above + 1, 0, task);
}

// Whether a step has become one's own only the reload knows.
function withAnswer(mine: MyTask, { task, steps }: TaskDetail): MyTask {
  const { title, area, status, priority, dueDate, waitingFor, nextStep, stepsDone, stepsTotal } = task;
  const ownSteps = steps.filter((s) => !s.done && mine.ownSteps.some((own) => own.id === s.id));
  const [nextDue] = [mine.role === "step" ? undefined : dueDate, ...ownSteps.map((s) => s.dueDate ?? dueDate)].filter(Boolean).sort();
  return { ...mine, title, area, status, priority, dueDate, waitingFor, nextStep, stepsDone, stepsTotal, task, ownSteps, nextDue };
}

// Callbacks for every mutation that answers with the changed task. The tenant and the place of the card come from the request.
export function useTaskUpdates() {
  const queryClient = useQueryClient();
  const reload = (tenantId: string, taskId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId, taskId } }) }),
      queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId } }) }),
      queryClient.invalidateQueries({ queryKey: listMyTasksQueryKey() }),
    ]);

  return {
    onSuccess: async (detail: TaskDetail, { path: { tenantId }, body }: { path: { tenantId: string }; body?: object }) => {
      // Answers can arrive in a different order than the changes were made. Comments do not raise the version.
      queryClient.setQueryData<TaskDetail>(getTaskQueryKey({ path: { tenantId, taskId: detail.task.id } }), (shown) =>
        shown && (shown.task.version > detail.task.version || (shown.task.version === detail.task.version && shown.comments.length > detail.comments.length)) ? shown : detail,
      );
      queryClient.setQueriesData<Task[]>({ queryKey: listTasksQueryKey({ path: { tenantId }, query: { order: "position" } }) }, (tasks) =>
        tasks && placed(tasks, detail.task, (body as { place?: TaskPlace } | undefined)?.place),
      );
      queryClient.setQueriesData<Task[]>({ queryKey: listTasksQueryKey({ path: { tenantId } }) }, (tasks) =>
        tasks?.map((t) => (t.id === detail.task.id && t.version <= detail.task.version ? detail.task : t)),
      );
      // Otherwise a board of personal tasks would show the card in its old column until the reload is here.
      queryClient.setQueriesData<MyTask[]>({ queryKey: listMyTasksQueryKey() }, (tasks) =>
        tasks?.map((t) => (t.id === detail.task.id && t.task.version <= detail.task.version ? withAnswer(t, detail) : t)),
      );
      await reload(tenantId, detail.task.id);
    },
    // Without the current version every further attempt would fail as well.
    onError: async (error: unknown, { path }: { path: { tenantId: string; taskId: string } }) => {
      if (["outdated", "not_found", "forbidden"].some((code) => hasErrorCode(error, code))) {
        await reload(path.tenantId, path.taskId);
      }
    },
  };
}

type Creating = { onSuccess: (created: TaskDetail & { tenantId: string }, body: TaskInput) => unknown; onError: (error: unknown, body: TaskInput) => unknown };

export function useCreateTask({ onSuccess, onError }: Creating) {
  const { ensure } = useTaskSpace();
  const updates = useTaskUpdates();
  return mutationOptions({
    // Without a connection it fails at once. Waiting for one would keep the dialog, which cannot be closed meanwhile.
    networkMode: "always",
    mutationFn: async (body: TaskInput) => {
      const tenantId = await ensure();
      const { data } = await createTask({ path: { tenantId }, body, throwOnError: true });
      // Not awaited, so that the next title can be typed at once.
      void updates.onSuccess(data, { path: { tenantId } });
      return { ...data, tenantId };
    },
    onSuccess,
    onError,
  });
}
