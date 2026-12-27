import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { IconBadge } from "./IconBadge";

type Props = { icon: ReactNode; label: string; value: number | undefined; hint?: string; to: string };

export function StatTile({ icon, label, value, hint, to }: Props) {
  return (
    <Card>
      <CardActionArea component={Link} to={to} sx={{ p: { xs: 1.5, sm: 2.5 }, height: "100%" }}>
        <Stack direction="row" spacing={{ xs: 1.25, sm: 2 }} sx={{ alignItems: "center" }}>
          <IconBadge>{icon}</IconBadge>
          <div>
            <Typography variant="h4" component="p">
              {value ?? "–"}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {label}
            </Typography>
            {hint && (
              <Typography variant="body2" color="textSecondary">
                {hint}
              </Typography>
            )}
          </div>
        </Stack>
      </CardActionArea>
    </Card>
  );
}
