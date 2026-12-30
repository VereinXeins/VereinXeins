import { useQuery, useQueryClient } from "@tanstack/react-query";

import { hasErrorCode } from "../../api/errors";
import type { TaskDetail, UserRef } from "../../api/gen";
import { getTaskQueryKey, listMyTasksQueryKey, listOfficesOptions, listTaskAssigneesOptions, listTaskLabelsQueryKey, listTasksQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";

// Who can be chosen for a task or step of the area.
export function useAssigneeOptions(areaId: number | undefined) {
  const { id: tenantId } = useTenant();
  const enabled = areaId !== undefined;
  const offices = useQuery({ ...listOfficesOptions({ path: { tenantId, areaId: areaId ?? 0 } }), enabled });
  const assignees = useQuery({ ...listTaskAssigneesOptions({ path: { tenantId }, query: { areaId: areaId ?? 0 } }), enabled });
  return { offices, assignees };
}

// Whoever was already chosen stays selectable without access, so that other fields can still be edited.
export function withFormer(people: UserRef[], before: UserRef | undefined): UserRef[] {
  return before && !people.some((p) => p.id === before.id) ? [...people, { id: before.id, displayName: `${before.displayName} (kein Zugang mehr)` }] : people;
}

// A label shows up on every task that carries it.
export function useReloadLabels() {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [listTaskLabelsQueryKey({ path: { tenantId } }), listTasksQueryKey({ path: { tenantId } }), [{ _id: "getTask" }], listMyTasksQueryKey()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

// Callbacks for every mutation that answers with the changed task.
export function useTaskUpdates() {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const reload = (taskId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId, taskId } }) }),
      queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId } }) }),
      queryClient.invalidateQueries({ queryKey: listMyTasksQueryKey() }),
    ]);

  return {
    onSuccess: async (detail: TaskDetail) => {
      // Answers can arrive in a different order than the changes were made. Comments do not raise the version.
      queryClient.setQueryData<TaskDetail>(getTaskQueryKey({ path: { tenantId, taskId: detail.task.id } }), (shown) =>
        shown && (shown.task.version > detail.task.version || (shown.task.version === detail.task.version && shown.comments.length > detail.comments.length)) ? shown : detail,
      );
      await reload(detail.task.id);
    },
    // Without the current version every further attempt would fail as well.
    onError: async (error: unknown, { path }: { path: { taskId: string } }) => {
      if (["outdated", "not_found", "forbidden"].some((code) => hasErrorCode(error, code))) {
        await queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId, taskId: path.taskId } }) });
      }
    },
  };
}
