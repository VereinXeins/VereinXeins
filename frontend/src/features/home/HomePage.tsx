import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";
import RouteOutlinedIcon from "@mui/icons-material/RouteOutlined";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import { AreaIcon } from "../../shared/AreaIcon";
import { areaKindLabel, roleLabel } from "../../shared/format";
import { useMe } from "../auth/session";
import { StatusCard } from "../status/StatusCard";

const upcoming = [
  { icon: <AssignmentOutlinedIcon />, title: "Aufgaben", text: "Fristen, Zuständigkeiten, Erinnerungen" },
  { icon: <RouteOutlinedIcon />, title: "Abläufe", text: "Wiederkehrende Vorgänge Schritt für Schritt" },
  { icon: <FolderOutlinedIcon />, title: "Ablage", text: "Dokumente je Bereich, sauber abgelegt" },
];

const today = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long" });

export function HomePage() {
  const me = useMe();

  return (
    <Stack spacing={4}>
      <Box>
          <Typography variant="overline" color="textSecondary">
            {today.format(new Date())}
          </Typography>
          <Typography variant="h4" component="h1" sx={{ mt: 0.5 }}>
            Hallo {me.user.displayName}
          </Typography>
          <Typography color="textSecondary" sx={{ mt: 1, maxWidth: 560 }}>
            Schön, dass du da bist. Hier entsteht dein Überblick über Aufgaben, Abläufe und Ablage.
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 2.5 }}>
            <Chip size="small" color="primary" variant="outlined" label={roleLabel[me.user.role]} />
            <Chip size="small" variant="outlined" sx={{ color: "text.secondary" }} label={`${me.areas.length} ${me.areas.length === 1 ? "Bereich" : "Bereiche"}`} />
          </Stack>
      </Box>

      <section>
        <SectionTitle title="Deine Bereiche" />
        {me.areas.length === 0 ? (
          <Card sx={{ p: 3 }}>
            <Typography color="textSecondary">
              {me.user.role === "admin"
                ? "Noch keine Bereiche angelegt. Lege unter „Bereiche & Ämter“ deinen Verein oder Bezirk an."
                : "Dir ist noch kein Bereich zugeordnet. Wende dich an einen Admin."}
            </Typography>
          </Card>
        ) : (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" } }}>
            {me.areas.map((a) => (
              <Card key={a.id} sx={{ transition: "border-color .2s, transform .2s", "&:hover": { borderColor: "secondary.main", transform: "translateY(-1px)" } }}>
                <CardActionArea component={Link} to="/bereiche" sx={{ p: 2.5 }}>
                  <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
                    <AreaIcon kind={a.kind} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600 }} noWrap>
                        {a.name}
                      </Typography>
                      <Typography variant="body2" color="textSecondary">
                        {areaKindLabel[a.kind]}
                      </Typography>
                    </Box>
                  </Stack>
                </CardActionArea>
              </Card>
            ))}
          </Box>
        )}
      </section>

      <section>
        <SectionTitle title="Bald verfügbar" />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
          {upcoming.map((u) => (
            <Card key={u.title} sx={{ p: 2.5, borderStyle: "dashed", bgcolor: "transparent" }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 1, color: "text.secondary" }}>
                {u.icon}
                <Typography sx={{ fontWeight: 600, color: "text.primary" }}>{u.title}</Typography>
              </Stack>
              <Typography variant="body2" color="textSecondary">
                {u.text}
              </Typography>
            </Card>
          ))}
        </Box>
      </section>

      <StatusCard />
    </Stack>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <Typography variant="overline" component="h2" color="textSecondary" sx={{ display: "block", mb: 1.5 }}>
      {title}
    </Typography>
  );
}
