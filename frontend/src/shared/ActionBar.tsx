import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

type Props = { label: string; title: string; hint: string; busy?: boolean; error?: ReactNode; children: ReactNode };

// Stays in view while a long form scrolls underneath.
export function ActionBar({ label, title, hint, busy, error, children }: Props) {
  return (
    <Box
      component="section"
      aria-label={label}
      sx={{
        position: "sticky",
        top: "var(--app-bar-height)",
        zIndex: 2,
        mx: { xs: -2, md: -5 },
        px: { xs: 2, md: 5 },
        py: 1.25,
        mb: 3,
        bgcolor: "background.default",
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <Stack direction={{ xs: "column", sm: "row" }} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between", columnGap: 2, rowGap: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography noWrap sx={{ fontWeight: 600, display: { xs: "none", sm: "block" } }}>
            {title}
          </Typography>
          <Typography variant="body2" color="textSecondary" noWrap role="status">
            {hint}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} inert={busy} sx={{ flexShrink: 0, justifyContent: "flex-end" }}>
          {children}
        </Stack>
      </Stack>
      {error && <Box sx={{ mt: 1 }}>{error}</Box>}
    </Box>
  );
}
