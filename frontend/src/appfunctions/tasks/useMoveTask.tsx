import { useMutation } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import type { Task, TaskStatus } from "../../api/gen";
import { updateTaskStatusMutation } from "../../api/gen/@tanstack/react-query.gen";
import { asksFirst, type AskedStatus } from "./columns";
import { useTaskUpdates } from "./queries";
import { StatusDialog } from "./StatusDialog";

type Move = { move: (task: Task, tenantId: string, to: TaskStatus) => void; pendingId?: string; error: unknown; dialog: ReactNode };

/** Changes the status of tasks of any tenant and asks first where an answer is needed. */
export function useMoveTask(): Move {
  const updates = useTaskUpdates();
  const [asking, setAsking] = useState<{ task: Task; tenantId: string; status: AskedStatus }>();
  // Kept apart from the mutation, which forgets the failure of one card as soon as another one is moved.
  const [error, setError] = useState<unknown>();
  const update = useMutation({
    ...updateTaskStatusMutation(),
    // The card has moved with the answer, nobody has to wait for the lists to load.
    onSuccess: (detail, variables) => void updates.onSuccess(detail, variables),
    onError: async (failure, variables) => {
      setError(failure);
      await updates.onError(failure, variables);
    },
  });
  const pendingId = update.isPending ? update.variables.path.taskId : undefined;

  const move = (task: Task, tenantId: string, to: TaskStatus) => {
    if (task.id === pendingId) {
      return;
    }
    setError(undefined);
    if (asksFirst(task, to)) {
      setAsking({ task, tenantId, status: to });
    } else {
      update.mutate({ path: { tenantId, taskId: task.id }, body: { status: to, version: task.version } });
    }
  };

  return { move, pendingId, error, dialog: asking && <StatusDialog {...asking} onClose={() => setAsking(undefined)} /> };
}
