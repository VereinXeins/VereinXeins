import Chip from "@mui/material/Chip";

import type { TaskStatus } from "../../api/gen";
import { statusLabel } from "./labels";

const look = {
  idea: { variant: "outlined", color: "default" },
  open: { variant: "outlined", color: "default" },
  in_progress: { variant: "outlined", color: "secondary" },
  waiting: { variant: "outlined", color: "warning" },
  done: { variant: "filled", color: "primary" },
  discarded: { variant: "filled", color: "default" },
} as const;

export function StatusChip({ status }: { status: TaskStatus }) {
  return <Chip size="small" label={statusLabel[status]} {...look[status]} />;
}
