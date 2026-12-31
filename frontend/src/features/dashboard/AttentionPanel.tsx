import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { createLink } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { IconBadge } from "../../shared/IconBadge";
import { Panel } from "../../shared/Panel";

// component={Link} on a ListItemButton loses the search of the link.
const ItemLink = createLink(ListItemButton);

export type AttentionItem = { key: string; icon: ReactNode; title: string; text: string; to: string; search?: Record<string, string> };

const emptyText = {
  pending: "Wird geladen …",
  failed: "Es konnte nicht alles geladen werden. Bitte lade die Seite neu.",
  complete: "Gerade ist nichts offen.",
};

export function AttentionPanel({ items, state }: { items: AttentionItem[]; state: keyof typeof emptyText }) {
  return (
    <Panel title="Braucht deine Aufmerksamkeit">
      {items.length > 0 ? (
        <List disablePadding sx={{ mx: -1.5 }}>
          {items.map((item) => (
            <ListItem key={item.key} disablePadding>
              <ItemLink to={item.to} search={item.search} sx={{ gap: 2, px: 1.5, borderRadius: "12px" }}>
                <IconBadge>{item.icon}</IconBadge>
                <ListItemText primary={item.title} secondary={item.text} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
                <ChevronRightIcon sx={{ color: "text.secondary" }} />
              </ItemLink>
            </ListItem>
          ))}
        </List>
      ) : (
        <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
          {state === "complete" && (
            <IconBadge>
              <TaskAltIcon />
            </IconBadge>
          )}
          <Typography color="textSecondary">{emptyText[state]}</Typography>
        </Stack>
      )}
    </Panel>
  );
}
