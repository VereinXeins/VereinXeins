import Box from "@mui/material/Box";
import type { ReactNode } from "react";

export function IconBadge({ children, size = 40, solid = false }: { children: ReactNode; size?: number; solid?: boolean }) {
  return (
    <Box
      aria-hidden
      sx={(t) => ({
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: "12px",
        display: "grid",
        placeItems: "center",
        color: solid ? "secondary.contrastText" : "text.primary",
        bgcolor: solid ? "secondary.main" : "highlight",
        "& svg": { fontSize: size * 0.55 },
        ...(!solid && t.applyStyles("dark", { color: t.vars!.palette.secondary.main })),
      })}
    >
      {children}
    </Box>
  );
}
