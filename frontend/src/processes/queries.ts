import { useQueryClient } from "@tanstack/react-query";

import { hasErrorCode } from "../api/errors";
import type { ProcessRunDetail } from "../api/gen";
import { getProcessRunQueryKey, listMyProcessStepsQueryKey, listProcessRunsQueryKey } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";

// Callbacks for every mutation that answers with the changed run.
export function useRunUpdates() {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const reload = (runId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getProcessRunQueryKey({ path: { tenantId, runId } }) }),
      queryClient.invalidateQueries({ queryKey: listProcessRunsQueryKey({ path: { tenantId } }) }),
      queryClient.invalidateQueries({ queryKey: listMyProcessStepsQueryKey() }),
    ]);

  return {
    onSuccess: async (detail: ProcessRunDetail) => {
      // Answers can arrive in a different order than the changes were made.
      queryClient.setQueryData<ProcessRunDetail>(getProcessRunQueryKey({ path: { tenantId, runId: detail.run.id } }), (shown) =>
        shown && shown.run.version > detail.run.version ? shown : detail,
      );
      await reload(detail.run.id);
    },
    // Without the current version every further attempt would fail as well.
    onError: async (error: unknown, { path }: { path: { runId: string } }) => {
      if (["outdated", "conflict", "not_found", "forbidden"].some((code) => hasErrorCode(error, code))) {
        await reload(path.runId);
      }
    },
  };
}
