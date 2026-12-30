import ButtonBase from "@mui/material/ButtonBase";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import type { Survey } from "../../api/gen";
import { Panel } from "../../shared/Panel";
import { daysLeftLabel } from "./deadline";
import { ResponseCounts } from "./ResponseCounts";

export function RunningSurveysPanel({ tenantId, surveys }: { tenantId: string; surveys: Survey[] }) {
  const running = surveys.filter((s) => s.status === "running").sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""));
  return (
    <Panel
      title="Laufende Umfragen"
      action={
        <Button size="small" component={Link} to={`/vereine/${tenantId}/umfragen`}>
          Alle
        </Button>
      }
    >
      {running.length === 0 && <Typography color="textSecondary">Gerade läuft keine Umfrage.</Typography>}
      <Stack spacing={1.5}>
        {running.slice(0, 4).map((s) => (
          <ButtonBase
            key={s.id}
            component={Link}
            to={`/vereine/${tenantId}/umfragen/${s.id}`}
            sx={{
              display: "block",
              textAlign: "left",
              p: 2,
              borderRadius: "12px",
              border: 1,
              borderColor: "divider",
              "&:hover": { borderColor: "secondary.main" },
              "&.Mui-focusVisible": { outline: 2, outlineColor: "text.primary", outlineOffset: 2 },
            }}
          >
            <Stack direction="row" sx={{ justifyContent: "space-between", gap: 2, mb: 1 }}>
              <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{s.name}</Typography>
              {s.deadline && (
                <Typography variant="body2" color="textSecondary" sx={{ whiteSpace: "nowrap" }}>
                  {daysLeftLabel(s.deadline)}
                </Typography>
              )}
            </Stack>
            <ResponseCounts survey={s} />
          </ButtonBase>
        ))}
      </Stack>
    </Panel>
  );
}
