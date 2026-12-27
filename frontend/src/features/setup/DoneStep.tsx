import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";

import type { SetupStep } from "../../api/gen";
import { useTenant } from "../auth/session";
import { StepStateIcon } from "./StepStateIcon";
import { stepStateLabel, type SetupStepInfo } from "./useSetupSteps";

export type NextPage = { path: string; label: string };

type Props = { steps: SetupStepInfo[]; nextPages: NextPage[]; onStep: (step: SetupStep) => void };

export function DoneStep({ steps, nextPages, onStep }: Props) {
  const { id: tenantId } = useTenant();
  const unfinished = steps.some((s) => s.state !== "done");

  return (
    <Stack spacing={4}>
      <Stack spacing={2}>
        <Typography>{unfinished ? "Was noch fehlt, kannst du jetzt oder später nachholen." : "Alles eingetragen. Euer Verein ist startklar."}</Typography>
        <Stack component="ul" spacing={1} sx={{ listStyle: "none", p: 0, m: 0 }}>
          {steps.map((step) => (
            <Stack key={step.key} component="li" direction="row" spacing={2} sx={{ alignItems: "center", minHeight: 48 }}>
              <StepStateIcon state={step.state} />
              <div style={{ flexGrow: 1 }}>
                <Typography sx={{ fontWeight: 600 }}>{step.title}</Typography>
                <Typography color="textSecondary">{step.state === "done" ? step.text : stepStateLabel[step.state]}</Typography>
              </div>
              {step.state !== "done" && (
                <Button size="large" aria-label={`${step.title} nachholen`} onClick={() => onStep(step.key)}>
                  Nachholen
                </Button>
              )}
            </Stack>
          ))}
        </Stack>
      </Stack>
      <Stack spacing={1.5}>
        <Typography variant="h6" component="h3">
          Wie geht es weiter?
        </Typography>
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5 }}>
          {nextPages.map(({ path, label }) => (
            <Button key={path} variant="outlined" size="large" component={Link} to={`/vereine/${tenantId}/${path}`}>
              {label}
            </Button>
          ))}
        </Stack>
      </Stack>
    </Stack>
  );
}
