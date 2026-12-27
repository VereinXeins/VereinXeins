import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { MyTask } from "../../api/gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LinkRow } from "../../shared/LinkRow";
import { Panel } from "../../shared/Panel";
import { ShortList } from "../../shared/ShortList";
import { DueDate } from "./DueDate";
import { taskPath } from "./access";

const shown = 4;

type Props = { tasks: MyTask[] | undefined; error: unknown; showClub: boolean };

export function NextTasksPanel({ tasks, error, showClub }: Props) {
  return (
    <Panel title="Deine Aufgaben">
      <ErrorAlert error={error} />
      {!tasks && !error && <Typography color="textSecondary">Wird geladen …</Typography>}
      {tasks?.length === 0 && !error && <Typography>Für dich ist gerade nichts zu tun. Schön!</Typography>}
      {!!tasks?.length && (
        <ShortList shown={shown} moreLabel={`Alle ${tasks.length} Aufgaben anzeigen`}>
          {tasks.map((t) => (
            <LinkRow key={t.id} to={taskPath(t)} title={t.title}>
              <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.5, mt: 0.5 }}>
                <DueDate task={t} large />
                {showClub && <Typography color="textSecondary">{t.tenant.name}</Typography>}
                {t.deputy && <Typography color="textSecondary">als Vertretung</Typography>}
              </Stack>
            </LinkRow>
          ))}
        </ShortList>
      )}
    </Panel>
  );
}
