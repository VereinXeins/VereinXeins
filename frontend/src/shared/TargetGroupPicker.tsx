import CheckIcon from "@mui/icons-material/Check";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useId } from "react";

import type { TargetGroup } from "../api/gen";
import { allTargetGroups, targetGroupLabel } from "./format";

type Props = { label: string; value: TargetGroup[]; onChange: (selected: TargetGroup[]) => void };

export function TargetGroupPicker({ label, value, onChange }: Props) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId}>
      <Typography id={labelId} variant="body2" color="textSecondary" sx={{ mb: 1 }}>
        {label}
      </Typography>
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
        {allTargetGroups.map((group) => {
          const selected = value.includes(group);
          return (
            <Chip
              key={group}
              clickable
              aria-pressed={selected}
              color={selected ? "secondary" : "default"}
              variant={selected ? "filled" : "outlined"}
              icon={selected ? <CheckIcon /> : undefined}
              label={targetGroupLabel[group]}
              onClick={() => onChange(selected ? value.filter((g) => g !== group) : [...value, group])}
            />
          );
        })}
      </Stack>
    </div>
  );
}
