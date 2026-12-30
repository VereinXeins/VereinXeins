import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { DueDate } from "../appfunctions/tasks/DueDate";
import { ErrorAlert } from "../shared/ErrorAlert";
import { LinkRow } from "../shared/LinkRow";
import { Panel } from "../shared/Panel";
import { ShortList } from "../shared/ShortList";
import type { Todo } from "../shared/todo";

const shown = 4;

type Props = { todos: Todo[]; pending: boolean; error: unknown };

export function TodoPanel({ todos, pending, error }: Props) {
  return (
    <Panel title="Deine Aufgaben">
      <ErrorAlert error={error} />
      {pending && <Typography color="textSecondary">Wird geladen …</Typography>}
      {todos.length === 0 && !pending && !error && <Typography>Für dich ist gerade nichts zu tun. Schön!</Typography>}
      {todos.length > 0 && !pending && (
        <ShortList shown={shown} moreLabel={`Alle ${todos.length} Aufgaben anzeigen`}>
          {todos.map((t) => (
            <LinkRow key={t.key} to={t.to} title={t.title}>
              <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.5, mt: 0.5 }}>
                <DueDate task={{ status: "open", dueDate: t.dueDate }} large />
                {t.notes.map((note) => (
                  <Typography key={note} color="textSecondary">
                    {note}
                  </Typography>
                ))}
              </Stack>
            </LinkRow>
          ))}
        </ShortList>
      )}
    </Panel>
  );
}
