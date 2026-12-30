import { notifyManager, useMutation } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { errorMessage, hasErrorCode } from "../../api/errors";
import type { Task, TaskPlace, TaskStatus } from "../../api/gen";
import { updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { asksFirst, type AskedStatus } from "./columns";
import { useTaskUpdates } from "./queries";
import { StatusDialog } from "./StatusDialog";

type Move = { move: (task: Task, tenantId: string, to: TaskStatus, place?: TaskPlace) => void; isPending: (id: string) => boolean; error: unknown; dialog: ReactNode };

/** Changes the status of tasks of any tenant or, with a place and the same status, only their order. Asks first where an answer is needed. */
export function useMoveTask(): Move {
  const updates = useTaskUpdates();
  const [asking, setAsking] = useState<{ task: Task; tenantId: string; status: AskedStatus; place?: TaskPlace }>();
  // Both are kept apart from the mutation, which only knows the card moved last.
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState<unknown>();
  const update = useMutation({
    ...updateTaskStatusMutation(),
    // The card has moved with the answer, nobody has to wait for the lists to load.
    onSuccess: (detail, variables) => void updates.onSuccess(detail, variables),
  });
  const isPending = (id: string) => pending.includes(id);

  const move = async (task: Task, tenantId: string, to: TaskStatus, place?: TaskPlace) => {
    if (isPending(task.id)) {
      return;
    }
    setError(undefined);
    const onlySorted = place && to === task.status;
    if (!onlySorted && asksFirst(task, to)) {
      setAsking({ task, tenantId, status: to, place });
      return;
    }
    const path = { tenantId, taskId: task.id };
    // Without them the server would take it for a change of what the task waits for.
    const { waitingFor, waitingWhat } = onlySorted ? task : {};
    setPending((ids) => [...ids, task.id]);
    try {
      await update.mutateAsync({ path, body: { status: to, version: task.version, place, waitingFor, waitingWhat } });
    } catch (failure) {
      const reason = hasErrorCode(failure, "outdated") ? "Jemand anderes hat die Aufgabe inzwischen geändert." : errorMessage(failure);
      setError({ code: "not_moved", message: `„${task.title}“ wurde nicht verschoben. ${reason}` });
      await updates.onError(failure, { path });
    } finally {
      // In line behind the changed lists, or the card would look finished at its old place for a moment.
      notifyManager.schedule(() => setPending((ids) => ids.filter((id) => id !== task.id)));
    }
  };

  return { move, isPending, error, dialog: asking && <StatusDialog {...asking} onClose={() => setAsking(undefined)} /> };
}
