import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useRef } from "react";

import type { MyTask } from "../api/gen";
import { DueDate } from "../appfunctions/tasks/DueDate";
import { ErrorAlert } from "../shared/ErrorAlert";
import { LinkRow } from "../shared/LinkRow";
import { Panel } from "../shared/Panel";
import { PrivateIcon } from "../shared/PrivateIcon";
import { ShortList } from "../shared/ShortList";
import type { Todo } from "../shared/todo";
import { useStepTicks } from "./useStepTicks";

const shown = 4;

type Props = { now: Todo[]; waiting: Todo[]; tasks: MyTask[]; pending: boolean; error: unknown };

export function NextUpPanel({ now, waiting, tasks, pending, error }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const ticks = useStepTicks(
    () => title.current?.closest("section"),
    () => title.current,
  );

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
            <Box sx={{ px: 1.5, pb: 1 }}>{ticks.boxes(task, todo.steps, todo.to)}</Box>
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
      <ErrorAlert error={ticks.error} />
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
