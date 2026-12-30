import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import type { MyProcessStep } from "../api/gen";
import { DueDate } from "../appfunctions/tasks/DueDate";
import { isOverdue } from "../appfunctions/tasks/labels";
import { runPath } from "./access";
import { stepReason } from "./labels";

/** Looks like a task in the same list, but leads to the run. */
export function StepRow({ step }: { step: MyProcessStep }) {
  const due = { status: "open", dueDate: step.dueDate } as const;
  return (
    <ListItem disablePadding divider sx={{ "&:last-child": { borderBottom: 0 } }}>
      <ListItemButton component={Link} to={runPath(step)} sx={{ display: "block", px: 2.5, py: 2, borderLeft: 4, borderColor: isOverdue(due) ? "secondary.main" : "transparent" }}>
        <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{step.title}</Typography>
        <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2.5, rowGap: 0.75, mt: 1, color: "text.secondary", "& svg": { fontSize: 18 } }}>
          <DueDate task={due} />
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", minWidth: 0 }}>
            <AccountTreeOutlinedIcon />
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {step.runTitle}
            </Typography>
          </Stack>
          <Typography variant="body2">{stepReason(step)}</Typography>
        </Stack>
      </ListItemButton>
    </ListItem>
  );
}
