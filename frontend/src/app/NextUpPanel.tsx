import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { MyTask } from "../api/gen";
import { getTaskQueryKey, listMyTasksQueryKey, listTasksQueryKey, updateTaskStepMutation } from "../api/gen/@tanstack/react-query.gen";
import { DueDate } from "../appfunctions/tasks/DueDate";
import { ErrorAlert } from "../shared/ErrorAlert";
import { LinkRow } from "../shared/LinkRow";
import { Panel } from "../shared/Panel";
import { PrivateIcon } from "../shared/PrivateIcon";
import { ShortList } from "../shared/ShortList";
import type { Todo } from "../shared/todo";

const shown = 4;

type Props = { now: Todo[]; waiting: Todo[]; tasks: MyTask[]; pending: boolean; error: unknown };

export function NextUpPanel({ now, waiting, tasks, pending, error }: Props) {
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

  const title = useRef<HTMLHeadingElement>(null);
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
    const panel = title.current?.closest("section");
    const next = last.neighbours.map((id) => panel?.querySelector<HTMLElement>(`input[value="${id}"]`)).find(Boolean);
    (next ?? panel?.querySelector<HTMLElement>(`a[href="${last.to}"]`) ?? title.current)?.focus();
  });

  const row = (todo: Todo) => {
    const task = tasks.find((t) => t.id === todo.key);
    return (
      <LinkRow
        key={todo.key}
        to={todo.to}
        title={todo.title}
        icon={todo.isPrivate && <PrivateIcon />}
        below={
          task &&
          !!todo.steps?.length && (
            <Box sx={{ px: 1.5, pb: 1 }}>
              {todo.steps.map((step, index) => (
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
                            const ids = todo.steps!.map((s) => s.id);
                            ticked.current = { box: target, to: todo.to, neighbours: [...ids.slice(index + 1), ...ids.slice(0, index).reverse()] };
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
                  <DueDate task={{ status: "open", dueDate: step.dueDate }} />
                </Stack>
              ))}
            </Box>
          )
        }
      >
        <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.5, mt: 0.5 }}>
          <DueDate task={{ status: "open", dueDate: todo.dueDate }} large />
          {todo.notes.map((note) => (
            <Typography key={note} color="textSecondary">
              {note}
            </Typography>
          ))}
        </Stack>
      </LinkRow>
    );
  };

  return (
    <Panel title="Jetzt dran" titleRef={title}>
      <ErrorAlert error={error} />
      <ErrorAlert error={check.error} />
      {pending && <Typography color="textSecondary">Wird geladen …</Typography>}
      {now.length + waiting.length === 0 && !pending && !error && <Typography>Für dich ist gerade nichts zu tun. Schön!</Typography>}
      {!pending && now.length > 0 && (
        <ShortList shown={shown} moreLabel={`Alle ${now.length} Aufgaben anzeigen`}>
          {now.map(row)}
        </ShortList>
      )}
      {!pending && waiting.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <Typography component="h3" sx={{ fontSize: "1.125rem", fontWeight: 600 }}>
            Wartet auf andere
          </Typography>
          <ShortList shown={shown} moreLabel={`Alle ${waiting.length} wartenden anzeigen`}>
            {waiting.map(row)}
          </ShortList>
        </Box>
      )}
    </Panel>
  );
}
