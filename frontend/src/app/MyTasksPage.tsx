import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import List from "@mui/material/List";
import type { ReactNode } from "react";

import { TasksFrame } from "../appfunctions/tasks/TasksPage";
import { EmptyState } from "../shared/EmptyState";
import { PagedList } from "../shared/PagedList";
import { usePages } from "../shared/usePages";
import { useOwnWork } from "./useOwnWork";

export function MyTasksPage() {
  const { rows, pending, error } = useOwnWork();
  return (
    <TasksFrame tab="mine" error={error} loading={pending} worksWithoutArea={rows.length > 0}>
      {!pending && rows.length > 0 && <PagedRows rows={rows} />}
      {!pending && !error && rows.length === 0 && (
        <EmptyState icon={<TaskAltOutlinedIcon />} title="Für dich ist gerade nichts zu tun" text="Hier stehen offene Aufgaben, für die du verantwortlich bist oder die du vertrittst, und Schritte aus Abläufen, die du jetzt erledigen kannst." />
      )}
    </TasksFrame>
  );
}

function PagedRows({ rows }: { rows: ReactNode[] }) {
  const pages = usePages(rows);
  return (
    <PagedList label="Aufgaben" pager={pages.pager} scrollKey="mine">
      <List disablePadding>{pages.rows}</List>
    </PagedList>
  );
}
