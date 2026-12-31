import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import Chip from "@mui/material/Chip";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import type { Task } from "../../api/gen";
import { cardLink } from "./cardLink";
import { DueDate } from "./DueDate";
import { LabelChips } from "./LabelChips";
import { inChargeLabel, isClosed, isOverdue, priorityLabel } from "./labels";
import { useTaskSpace } from "./space";
import { StatusChip } from "./StatusChip";

export function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <List disablePadding>
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
    </List>
  );
}

export function TaskRow({ task: t, note }: { task: Task; note?: string }) {
  const { tenantId = "", isPrivate } = useTaskSpace();
  return (
    <ListItem disablePadding divider sx={{ "&:last-child": { borderBottom: 0 } }}>
      <ListItemButton
        component={Link}
        {...cardLink(tenantId, t.id)}
        sx={{ display: "block", px: 2.5, py: 2, borderLeft: 4, borderColor: isOverdue(t) ? "secondary.main" : "transparent" }}
      >
        <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.5 }}>
          <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere", mr: 0.5 }}>{t.title}</Typography>
          {t.priority !== "normal" && !isClosed(t.status) && <Chip size="small" variant="outlined" color="warning" label={priorityLabel[t.priority]} />}
          <StatusChip status={t.status} />
          <LabelChips labels={t.labels} max={3} />
        </Stack>
        <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2.5, rowGap: 0.75, mt: 1, color: "text.secondary", "& svg": { fontSize: 18 } }}>
          <DueDate task={t} />
          {!isPrivate && (
            <>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <PersonOutlinedIcon />
                <Typography variant="body2">{inChargeLabel(t)}</Typography>
              </Stack>
              <Typography variant="body2">{t.area.active ? t.area.name : `${t.area.name} (deaktiviert)`}</Typography>
            </>
          )}
          {t.stepsTotal > 0 && (
            <Typography variant="body2">
              {t.stepsDone} von {t.stepsTotal} Teilschritten
            </Typography>
          )}
        </Stack>
        {note && (
          <Typography variant="body2" sx={{ mt: 0.75, overflowWrap: "anywhere" }}>
            {note}
          </Typography>
        )}
        {t.waitingFor && (
          <Typography variant="body2" sx={{ mt: 0.75, overflowWrap: "anywhere" }}>
            Wartet auf {t.waitingFor}
            {t.waitingWhat && `: ${t.waitingWhat}`}
          </Typography>
        )}
      </ListItemButton>
    </ListItem>
  );
}
