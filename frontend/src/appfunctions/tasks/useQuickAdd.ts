import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { errorMessage } from "../../api/errors";
import type { NewTaskStatus, Task, TaskInput } from "../../api/gen";
import { useCreateTask } from "./queries";

/** Open is undefined before the first use. */
export type Draft = { open?: boolean; title?: string; areaId?: number; pending?: boolean; created?: Task; error?: unknown };

/** What is typed below the columns and its requests. A phone shows the form of one column only, and that of another must not lose anything. */
export function useQuickAdd() {
  const [drafts, setDrafts] = useState<Partial<Record<NewTaskStatus, Draft>>>({});
  const edit = (status: NewTaskStatus, change: Draft) => setDrafts((all) => ({ ...all, [status]: { ...all[status], ...change } }));
  // Kept apart from the mutation, which only knows the task created last.
  const { mutate } = useMutation(
    useCreateTask({
      onSuccess: ({ task }, { status = "open" }) => edit(status, { pending: false, title: "", created: task }),
      onError: (error, { status = "open", title }) =>
        edit(status, { pending: false, error: { code: "not_created", message: `„${title.trim()}“ wurde nicht angelegt. ${errorMessage(error)}` } }),
    }),
  );
  const add = (status: NewTaskStatus, task: TaskInput) => {
    edit(status, { pending: true, created: undefined, error: undefined });
    mutate({ ...task, status });
  };
  return { drafts, edit, add, error: Object.values(drafts).find((d) => d.error)?.error };
}
