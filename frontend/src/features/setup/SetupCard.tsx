import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import { Meter } from "../../shared/Meter";
import { Panel } from "../../shared/Panel";
import { useTenant } from "../auth/session";
import { setupPath } from "./access";
import { StepStateIcon } from "./StepStateIcon";
import { stepStateLabel, useSetupSteps } from "./useSetupSteps";

export function SetupCard() {
  const tenant = useTenant();
  const { steps, settled, isLoaded } = useSetupSteps();
  if (!isLoaded) {
    return null;
  }
  const allSettled = settled === steps.length;
  const all = [...steps, { key: "done", title: "Fertig", state: "open" as const }];

  return (
    <Panel title="Ersteinrichtung" action={<Typography color="textSecondary">{settled} von {all.length} Schritten</Typography>}>
      <Typography sx={{ mb: 2 }}>
        {allSettled ? "Fast geschafft: Du musst die Einrichtung nur noch abschließen." : "In wenigen Schritten ist euer Verein startklar. Du kannst jederzeit unterbrechen."}
      </Typography>
      <Meter value={settled} max={all.length} label="Fortschritt der Ersteinrichtung" />
      <Box component="ul" sx={{ listStyle: "none", p: 0, my: 2.5, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", xl: `repeat(${all.length}, 1fr)` } }}>
        {all.map((step) => (
          <Stack key={step.key} component="li" direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <StepStateIcon state={step.state} />
            <div>
              <Typography sx={{ fontWeight: 600 }}>{step.title}</Typography>
              <Typography variant="body2" color="textSecondary">
                {stepStateLabel[step.state]}
              </Typography>
            </div>
          </Stack>
        ))}
      </Box>
      <Button variant="contained" size="large" endIcon={<ArrowForwardIcon />} component={Link} to={`/vereine/${tenant.id}/${setupPath}`}>
        {allSettled ? "Zum Abschluss" : settled === 0 ? "Einrichtung starten" : "Einrichtung fortsetzen"}
      </Button>
    </Panel>
  );
}
