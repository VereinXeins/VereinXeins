import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

/** A part of the window of a card. */
export function Section({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", minHeight: 36, mb: 1, "& > svg": { color: "text.secondary" } }}>
        {icon}
        <Typography component="h3" sx={{ fontWeight: 650, flexGrow: 1 }}>
          {title}
        </Typography>
        {action}
      </Stack>
      <Box sx={{ pl: { md: 4.5 } }}>{children}</Box>
    </section>
  );
}
