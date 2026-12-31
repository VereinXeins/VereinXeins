import Chip from "@mui/material/Chip";

import type { TaskStatus } from "../../api/gen";
import { useColumns } from "./useColumns";

const look = {
  idea: { variant: "outlined", color: "default" },
  open: { variant: "outlined", color: "default" },
  in_progress: { variant: "outlined", color: "secondary" },
  waiting: { variant: "outlined", color: "warning" },
  done: { variant: "filled", color: "primary" },
  discarded: { variant: "filled", color: "default" },
} as const;

export function StatusChip({ status }: { status: TaskStatus }) {
  const { names } = useColumns();
  return <Chip size="small" label={names[status]} {...look[status]} />;
}
