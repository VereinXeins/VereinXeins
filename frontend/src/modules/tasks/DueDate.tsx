import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { Task } from "../../api/gen";
import { formatDate } from "../../shared/format";
import { dueLabel, isClosed, isOverdue } from "./labels";

export function DueDate({ task }: { task: Pick<Task, "status" | "dueDate"> }) {
  if (!task.dueDate) {
    return null;
  }
  if (isOverdue(task)) {
    return <Chip size="small" color="secondary" icon={<WarningAmberRoundedIcon />} label={dueLabel(task.dueDate)} sx={{ fontWeight: 700 }} />;
  }
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", "& svg": { fontSize: 18 } }}>
      <EventOutlinedIcon />
      <Typography variant="body2">{isClosed(task.status) ? `Frist war ${formatDate(task.dueDate)}` : dueLabel(task.dueDate)}</Typography>
    </Stack>
  );
}
