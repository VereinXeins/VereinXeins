import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

type Props = { overline?: string; title: string; text?: string; children?: ReactNode };

export function HeroBanner({ overline, title, text, children }: Props) {
  return (
    <Box
      data-color-scheme="dark"
      sx={{
        p: { xs: 3, md: 4 },
        borderRadius: "18px",
        color: "text.primary",
        bgcolor: "AppBar.defaultBg",
        "--rings-start": { xs: "80%", md: "55%" },
        backgroundImage: ({ vars }) =>
          `linear-gradient(90deg, ${vars!.palette.AppBar.defaultBg} var(--rings-start), transparent), repeating-radial-gradient(circle at 100% 0%, transparent 0 34px, ${vars!.palette.secondary.main} 35px 36px)`,
      }}
    >
      {overline && (
        <Typography variant="overline" sx={{ color: "secondary.main" }}>
          {overline}
        </Typography>
      )}
      <Typography variant="h4" component="h1" sx={{ overflowWrap: "anywhere" }}>
        {title}
      </Typography>
      {text && (
        <Typography color="textSecondary" sx={{ mt: 1, maxWidth: { xs: "78%", sm: 560 } }}>
          {text}
        </Typography>
      )}
      {children && (
        <Stack direction="row" sx={{ mt: 3, flexWrap: "wrap", gap: 1.5 }}>
          {children}
        </Stack>
      )}
    </Box>
  );
}
