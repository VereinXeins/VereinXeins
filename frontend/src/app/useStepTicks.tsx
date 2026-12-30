import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { MyTask } from "../api/gen";
import { getTaskQueryKey, listMyTasksQueryKey, listTasksQueryKey, updateTaskStepMutation } from "../api/gen/@tanstack/react-query.gen";
import { DueDate } from "../appfunctions/tasks/DueDate";

type Step = { id: string; title: string; dueDate?: string };

/**
 * Boxes to tick off own steps in personal lists. When a ticked box is gone, the focus goes to the next one,
 * else to the link of its entry, else to `rest`. All of these are looked for inside `area`.
 */
export function useStepTicks(area: () => Element | null | undefined, rest: () => HTMLElement | null) {
  const queryClient = useQueryClient();
  // Returning the promise keeps the boxes disabled until the new version of the task is here.
  const check = useMutation({
    ...updateTaskStepMutation(),
    onSettled: (_data, _error, { path: { tenantId, taskId } }) =>
      Promise.all(
        [listMyTasksQueryKey(), listTasksQueryKey({ path: { tenantId } }), getTaskQueryKey({ path: { tenantId, taskId } })].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });

  const ticked = useRef<{ box: HTMLInputElement; to: string; neighbours: string[] } | null>(null);

  // The focus of a ticked box would be lost with it. Waits for the reload, because disabled boxes take no focus.
  useEffect(() => {
    const last = ticked.current;
    if (!last || last.box.isConnected || check.isPending) {
      return;
    }
    ticked.current = null;
    if (document.activeElement !== document.body) {
      return;
    }
    const scope = area();
    const next = last.neighbours.map((id) => scope?.querySelector<HTMLElement>(`input[value="${id}"]`)).find(Boolean);
    (next ?? scope?.querySelector<HTMLElement>(`a[href="${last.to}"]`) ?? rest())?.focus();
  });

  const boxes = (task: MyTask, steps: Step[], to: string) =>
    steps.map((step, index) => (
      <Stack key={step.id} direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap", alignItems: "center" }}>
        <FormControlLabel
          disabled={check.isPending}
          control={
            <Checkbox
              color="secondary"
              value={step.id}
              checked={check.isPending && check.variables.path.stepId === step.id}
              onChange={({ target }) => {
                // Safari does not focus a box clicked with the mouse; then nothing is moved.
                if (document.activeElement === target) {
                  const ids = steps.map((s) => s.id);
                  ticked.current = { box: target, to, neighbours: [...ids.slice(index + 1), ...ids.slice(0, index).reverse()] };
                }
                check.mutate(
                  { path: { tenantId: task.tenant.id, taskId: task.id, stepId: step.id }, body: { version: task.task.version, title: step.title, done: true } },
                  { onError: () => (ticked.current = null) },
                );
              }}
            />
          }
          label={<Box component="span">{step.title}</Box>}
          sx={{ minHeight: 48, minWidth: 0, mr: 0, overflowWrap: "anywhere" }}
        />
        <DueDate task={{ status: "open", dueDate: step.dueDate }} />
      </Stack>
    ));

  return { boxes, error: check.error };
}
