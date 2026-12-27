import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import FactCheckOutlinedIcon from "@mui/icons-material/FactCheckOutlined";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { FormEvent, ReactNode } from "react";

import { BrandMark } from "../../shared/BrandMark";
import { ColorModeToggle } from "../../shared/ColorModeToggle";

const highlights = [
  { icon: <AccountTreeOutlinedIcon />, text: "Vereine, Bezirk und Ämter an einem Ort" },
  { icon: <ShieldOutlinedIcon />, text: "Jede Person sieht nur ihre Bereiche" },
  { icon: <FactCheckOutlinedIcon />, text: "Jede Änderung nachvollziehbar protokolliert" },
];

export function AuthCard({ title, intro, onSubmit, children }: { title: string; intro?: string; onSubmit: () => void; children: ReactNode }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", gridTemplateColumns: { xs: "1fr", md: "1.1fr 1fr" } }}>
      <Box
        data-color-scheme="dark"
        sx={{
          display: { xs: "none", md: "flex" },
          flexDirection: "column",
          justifyContent: "space-between",
          p: 6,
          borderRight: 1,
          borderColor: "divider",
          bgcolor: "background.default",
          color: "text.primary",
        }}
      >
        <Box>
          <BrandMark size="large" />
        </Box>
        <Box sx={{ maxWidth: 480 }}>
          <Typography variant="h3" component="p" sx={{ fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1, mb: 2 }}>
            Ehrenamt,{" "}
            <Box component="span" sx={{ color: "secondary.main" }}>
              gut organisiert.
            </Box>
          </Typography>
          <Typography color="textSecondary" sx={{ mb: 4, fontSize: "1.05rem" }}>
            Aufgaben, Abläufe und Ablage für Ehrenamtliche in Vereinen und Bezirk.
          </Typography>
          <Stack spacing={1.5}>
            {highlights.map((h) => (
              <Stack key={h.text} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                <Box sx={{ color: "secondary.main", display: "flex", p: 1, borderRadius: 2, bgcolor: "action.hover", border: 1, borderColor: "divider" }}>
                  {h.icon}
                </Box>
                <Typography sx={{ color: "text.primary" }}>{h.text}</Typography>
              </Stack>
            ))}
          </Stack>
        </Box>
        <Typography variant="caption" color="textSecondary" >
          Internes Werkzeug für Ehrenamtliche
        </Typography>
      </Box>

      <Box sx={{ position: "relative", display: "grid", placeItems: "center", p: { xs: 2.5, sm: 4 } }}>
        <Box sx={{ position: "absolute", top: 16, right: 16 }}>
          <ColorModeToggle />
        </Box>
        <Stack component="form" spacing={2.5} onSubmit={submit} noValidate sx={{ width: "100%", maxWidth: 400 }}>
          <Box sx={{ display: { md: "none" }, mb: 2 }}>
            <BrandMark />
          </Box>
          <div>
            <Typography variant="h4" component="h1">
              {title}
            </Typography>
            {intro && (
              <Typography color="textSecondary" sx={{ mt: 1 }}>
                {intro}
              </Typography>
            )}
          </div>
          {children}
        </Stack>
      </Box>
    </Box>
  );
}

