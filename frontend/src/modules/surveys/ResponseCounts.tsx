import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";

import type { Survey } from "../../api/gen";

// No share of the invited: unassigned and repeated anonymous answers count too, so it would overstate participation.
export function ResponseCounts({ survey }: { survey: Survey }) {
  return (
    <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
      <Chip size="small" color="secondary" label={`Antworten: ${survey.responded}`} sx={{ fontWeight: 700 }} />
      <Chip size="small" variant="outlined" label={`Eingeladen: ${survey.participants}`} />
    </Stack>
  );
}
