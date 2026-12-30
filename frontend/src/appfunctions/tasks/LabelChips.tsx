import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";

import type { TaskLabelRef } from "../../api/gen";

const screenReaderOnly = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" };

export function LabelChips({ labels, max = labels.length }: { labels: TaskLabelRef[]; max?: number }) {
  const rest = labels.slice(max);
  const more = `${rest.length === 1 ? "1 weiteres Label" : `${rest.length} weitere Labels`}: ${rest.map((l) => l.name).join(", ")}`;
  return (
    <>
      {labels.slice(0, max).map((l) => (
        <Chip key={l.id} size="small" variant="outlined" label={l.name} />
      ))}
      {rest.length > 0 && (
        <Chip
          size="small"
          variant="outlined"
          title={more}
          label={
            <>
              <span aria-hidden="true">+{rest.length}</span>
              <Box component="span" sx={screenReaderOnly}>
                {more}
              </Box>
            </>
          }
        />
      )}
    </>
  );
}
