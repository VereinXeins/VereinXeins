import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { Task } from "../../api/gen";
import { daysLeft } from "../../shared/calendarDay";
import { formatDate } from "../../shared/format";
import { dueLabel, isClosed, isOverdue } from "./labels";

export function DueDate({ task, large = false }: { task: Pick<Task, "status" | "dueDate">; large?: boolean }) {
  if (!task.dueDate) {
    return null;
  }
  if (isOverdue(task)) {
    return <Chip size={large ? "medium" : "small"} color="secondary" icon={<WarningAmberRoundedIcon />} label={dueLabel(task.dueDate)} sx={{ fontWeight: 700, ...(large && { fontSize: "1rem" }) }} />;
  }
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", "& svg": { fontSize: 18 } }}>
      <EventOutlinedIcon />
      <Typography variant={large ? "body1" : "body2"} sx={{ fontWeight: large && daysLeft(task.dueDate) === 0 ? 700 : undefined }}>{isClosed(task.status) ? `Frist war ${formatDate(task.dueDate)}` : dueLabel(task.dueDate)}</Typography>
    </Stack>
  );
}
