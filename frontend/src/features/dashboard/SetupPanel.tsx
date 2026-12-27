import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import { Meter } from "../../shared/Meter";
import { Panel } from "../../shared/Panel";

export type SetupStep = { label: string; done: boolean; to: string };

export function SetupPanel({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Panel
      title="Erste Schritte"
      action={
        <Typography variant="body2" color="textSecondary">
          {done} von {steps.length} erledigt
        </Typography>
      }
    >
      <Meter value={done} max={steps.length} label="Fortschritt der Einrichtung" />
      <Box sx={{ display: "grid", gap: 1.5, mt: 2.5, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
        {steps.map((step) => (
          <ButtonBase
            key={step.label}
            component={Link}
            to={step.to}
            sx={{
              gap: 1.5,
              p: 1.5,
              justifyContent: "flex-start",
              textAlign: "left",
              borderRadius: "12px",
              border: 1,
              borderColor: "divider",
              bgcolor: step.done ? "transparent" : "highlight",
              "&:hover": { borderColor: "secondary.main" },
              "&.Mui-focusVisible": { outline: 2, outlineColor: "text.primary", outlineOffset: 2 },
            }}
          >
            {step.done ? <CheckCircleIcon sx={{ color: "secondary.main" }} titleAccess="Erledigt:" /> : <RadioButtonUncheckedIcon titleAccess="Offen:" />}
            <Typography variant="body2" sx={{ flexGrow: 1, fontWeight: step.done ? 400 : 600, color: step.done ? "text.secondary" : "text.primary" }}>
              {step.label}
            </Typography>
            {!step.done && <ChevronRightIcon fontSize="small" />}
          </ButtonBase>
        ))}
      </Box>
    </Panel>
  );
}
