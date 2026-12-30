import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import Box from "@mui/material/Box";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { linkProps, type LinkTarget } from "./linkTarget";

type Props = { to: LinkTarget; icon?: ReactNode; title: string; children?: ReactNode; below?: ReactNode };

// `below` is for controls of the row, which must not be part of the link.
export function LinkRow({ to, icon, title, children, below }: Props) {
  return (
    <ListItem disablePadding divider sx={{ flexDirection: "column", alignItems: "stretch", "&:last-child": { borderBottom: 0 } }}>
      <ListItemButton component={Link} {...linkProps(to)} sx={{ gap: 2, px: 1.5, py: 2, minHeight: 64 }}>
        {icon}
        <Box sx={{ minWidth: 0, flexGrow: 1, overflowWrap: "anywhere" }}>
          <Typography sx={{ fontSize: "1.125rem", fontWeight: 600 }}>{title}</Typography>
          {children}
        </Box>
        <ChevronRightIcon sx={{ color: "text.secondary" }} />
      </ListItemButton>
      {below}
    </ListItem>
  );
}
