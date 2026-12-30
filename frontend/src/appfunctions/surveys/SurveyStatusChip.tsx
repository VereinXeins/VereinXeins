import Chip from "@mui/material/Chip";

import type { SurveyStatus } from "../../api/gen";
import { statusLabel } from "./filters";
import { statusIcon } from "./statusIcon";

const look = {
  draft: { variant: "outlined", color: "default" },
  running: { variant: "filled", color: "secondary" },
  closed: { variant: "filled", color: "primary" },
} as const;

export function SurveyStatusChip({ status }: { status: SurveyStatus }) {
  return <Chip icon={statusIcon[status]} label={statusLabel[status]} {...look[status]} sx={{ flexShrink: 0, fontWeight: 600 }} />;
}
