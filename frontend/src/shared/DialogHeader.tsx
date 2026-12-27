import Box from "@mui/material/Box";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

import { IconBadge } from "./IconBadge";

export function DialogHeader({ icon, title, subtitle }: { icon: ReactNode; title: string; subtitle?: string }) {
  return (
    <Box
      data-color-scheme="dark"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        px: 3,
        py: 2.5,
        flexShrink: 0,
        color: "text.primary",
        bgcolor: "AppBar.defaultBg",
        borderBottom: 3,
        borderColor: "secondary.main",
      }}
    >
      <IconBadge solid size={44}>
        {icon}
      </IconBadge>
      <Box sx={{ minWidth: 0 }}>
        <DialogTitle sx={{ p: 0, overflowWrap: "anywhere" }}>{title}</DialogTitle>
        {subtitle && (
          <Typography variant="body2" color="textSecondary">
            {subtitle}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
