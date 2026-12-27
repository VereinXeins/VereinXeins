import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import RemoveCircleOutlineIcon from "@mui/icons-material/RemoveCircleOutlined";

import type { StepState } from "./useSetupSteps";

// Always next to a text with the same meaning.
export function StepStateIcon({ state }: { state: StepState }) {
  if (state === "done") {
    return <CheckCircleIcon sx={{ color: "secondary.main" }} />;
  }
  return state === "skipped" ? <RemoveCircleOutlineIcon sx={{ color: "text.secondary" }} /> : <RadioButtonUncheckedIcon sx={{ color: "text.secondary" }} />;
}
