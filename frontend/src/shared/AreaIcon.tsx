import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import HubOutlinedIcon from "@mui/icons-material/HubOutlined";
import Box from "@mui/material/Box";

import type { AreaKind } from "../api/gen";

const tone: Record<AreaKind, string> = { club: "primary.main", district: "secondary.main" };

export function AreaIcon({ kind, size = 40 }: { kind: AreaKind; size?: number }) {
  const Icon = kind === "district" ? HubOutlinedIcon : GroupsOutlinedIcon;
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: "12px",
        display: "grid",
        placeItems: "center",
        color: tone[kind],
        bgcolor: "action.hover",
        border: 1,
        borderColor: "divider",
      }}
    >
      <Icon sx={{ fontSize: size * 0.55 }} />
    </Box>
  );
}
