import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext } from "react";

import { dataWhileAllowed, hasErrorCode } from "../../api/errors";
import { orderTaskColumns, updateTaskColumn, type TaskColumn, type TaskColumnOrderInput, type TaskStatus } from "../../api/gen";
import { listTaskColumnsOptions, listTaskColumnsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { columns, type Column } from "./columns";
import { statusLabel } from "./labels";
import { TaskSpaceContext } from "./space";

const unchanged: TaskColumn[] = columns.map((status) => ({ status, version: 0 }));

// A column that is missing has never been changed.
function toColumns(saved: TaskColumn[]) {
  const order: Column[] = [...new Set([...saved.map((c) => c.status), ...columns])];
  const find = (status: TaskStatus) => saved.find((c) => c.status === status);
  return {
    order,
    /** In the order of the board, "Verworfen" last. */
    names: Object.fromEntries([...order, "discarded" as const].map((s) => [s, find(s)?.name ?? statusLabel[s]])) as Record<TaskStatus, string>,
    versions: Object.fromEntries(order.map((c) => [c, find(c)?.version ?? 0])) as Record<Column, number>,
  };
}

const standard = toColumns(unchanged);

/** Names and order of the columns in the current space. Outside of one, where several clubs come together, they are the standard ones. */
export function useColumns() {
  const space = useContext(TaskSpaceContext);
  const tenantId = space?.tenantId ?? "";
  // Every card asks for them, but they hardly ever change.
  const query = useQuery({ ...listTaskColumnsOptions({ path: { tenantId } }), enabled: !!tenantId, staleTime: 60_000, select: toColumns });
  // Only the first time. Another try after an error must not take away what is on the screen, with texts being written in it.
  return { ...(dataWhileAllowed(query) ?? standard), canChange: !!space?.canManageLabels, isLoading: query.isLoading && !query.isFetched, error: query.error };
}

/** For people who canChange. */
export function useColumnChanges() {
  const space = useContext(TaskSpaceContext);
  const { versions } = useColumns();
  const queryClient = useQueryClient();

  const keep = async (tenantId: string, change: (all?: TaskColumn[]) => TaskColumn[]) => {
    const queryKey = listTaskColumnsQueryKey({ path: { tenantId } });
    // An answer that is still on its way would bring the old state back.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<TaskColumn[]>(queryKey, change);
  };

  const reload = async () => toColumns(await queryClient.fetchQuery({ ...listTaskColumnsOptions({ path: { tenantId: await space!.ensure() } }), staleTime: 0 }));

  return {
    rename: async ({ column, name, before }: { column: Column; name: string; before: { name: string; version: number } }) => {
      const tenantId = await space!.ensure();
      const send = (version: number) => updateTaskColumn({ path: { tenantId, status: column }, body: { name, version }, throwOnError: true });
      const { data } = await send(before.version).catch(async (error: unknown) => {
        // Moving the columns raises the versions too, but only another name is worth a question.
        const now = hasErrorCode(error, "outdated") && (await reload());
        if (!now || now.names[column] !== before.name) {
          throw error;
        }
        return send(now.versions[column]);
      });
      await keep(tenantId, (all = unchanged) => all.map((c) => (c.status === column ? data : c)));
    },
    arrange: async (order: Column[]) => {
      const tenantId = await space!.ensure();
      const { data } = await orderTaskColumns({ path: { tenantId }, body: { columns: order.map((status) => ({ status, version: versions[status] })) as TaskColumnOrderInput["columns"] }, throwOnError: true });
      await keep(tenantId, () => data);
    },
    reload,
  };
}
