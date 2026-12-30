import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { MyTask } from "../api/gen";
import { updateTaskStepMutation } from "../api/gen/@tanstack/react-query.gen";
import { cardKey, findCardLink } from "../appfunctions/tasks/cardLink";
import { DueDate } from "../appfunctions/tasks/DueDate";
import { useTaskUpdates } from "../appfunctions/tasks/queries";
import { DueBadge } from "../appfunctions/tasks/TaskCard";

type Step = { id: string; title: string; dueDate?: string };

// On a board card: its small type, and the date under the title of the step.
const cardSx = { flexDirection: "column", alignItems: "flex-start", gap: 0, "& .MuiFormControlLabel-root": { ml: -1.25 }, "& .MuiFormControlLabel-label": { fontSize: "0.875rem", py: 0.5 }, "& .MuiFormControlLabel-root ~ *": { ml: 3.5, mt: -0.5, mb: 0.5 } };

/**
 * Boxes to tick off own steps in personal lists. When a ticked box is gone, the focus goes to the next one,
 * else to the link of its entry, else to `rest`. All of these are looked for inside `area`.
 */
export function useStepTicks(area: () => Element | null | undefined, rest: () => HTMLElement | null) {
  const updates = useTaskUpdates();
  // Returning the promise keeps the boxes disabled until the reload is here.
  const check = useMutation({ ...updateTaskStepMutation(), onSuccess: updates.onSuccess, onError: updates.onError });

  const ticked = useRef<{ box: HTMLInputElement; card: string; neighbours: string[] } | null>(null);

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
    (next ?? (scope && findCardLink(scope, last.card)) ?? rest())?.focus();
  });

  const boxes = (task: MyTask, steps: Step[], onCard = false) =>
    steps.map((step, index) => (
      <Stack key={step.id} direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap", alignItems: "center", ...(onCard && cardSx) }}>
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
                  ticked.current = { box: target, card: cardKey(task.tenant.id, task.id), neighbours: [...ids.slice(index + 1), ...ids.slice(0, index).reverse()] };
                }
                check.mutate(
                  { path: { tenantId: task.tenant.id, taskId: task.id, stepId: step.id }, body: { version: task.task.version, title: step.title, done: true } },
                  { onError: () => (ticked.current = null) },
                );
              }}
            />
          }
          label={step.title}
          sx={{ minHeight: 48, minWidth: 0, mr: 0, overflowWrap: "anywhere" }}
        />
        {onCard ? step.dueDate && <DueBadge status="open" dueDate={step.dueDate} /> : <DueDate task={{ status: "open", dueDate: step.dueDate }} />}
      </Stack>
    ));

  return { boxes, error: check.error };
}
