import { useQueryClient } from "@tanstack/react-query";

import { hasErrorCode } from "../../api/errors";
import type { TaskDetail } from "../../api/gen";
import { getTaskQueryKey, listMyTasksQueryKey, listTasksQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";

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
