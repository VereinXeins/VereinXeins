import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import RemoveCircleOutlinedIcon from "@mui/icons-material/RemoveCircleOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useId, useState } from "react";

import type { Channel, ProcessStep, ProcessStepActionRequest, ProcessValues, UserRef } from "../api/gen";
import { useMe } from "../features/auth/session";
import { DueDate } from "../appfunctions/tasks/DueDate";
import { ErrorAlert } from "../shared/ErrorAlert";
import { formatDateTime } from "../shared/format";
import { CompleteStepDialog } from "./CompleteStepDialog";
import { ValueList } from "./fields";
import { assignee, lightLabel } from "./labels";

const icon = { open: <RadioButtonUncheckedIcon />, done: <CheckCircleIcon />, skipped: <RemoveCircleOutlinedIcon /> };

export type StepAction = { action: ProcessStepActionRequest["action"]; result?: ProcessValues; onSuccess?: () => void };

type Props = {
  step: ProcessStep;
  responsible: UserRef;
  channels: Channel[];
  pending: boolean;
  error: unknown;
  onAction: (action: StepAction) => void;
  // Forgets the error of the last action, so it does not show up where it does not belong.
  onForgetError: () => void;
};

export function StepCard({ step, responsible, channels, pending, error, onAction, onForgetError }: Props) {
  const me = useMe();
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const open = step.state === "open";
  const mine = step.claimedBy?.id === me.user.id;
  const waiting = step.waitingFor.length > 0;
  const ask = (asking: boolean) => {
    onForgetError();
    setAsking(asking);
  };
  // Somebody else can close the step while the dialog is open. It must not come back when the step is reopened.
  if (asking && !open) {
    setAsking(false);
  }

  return (
    <Card component="li" aria-labelledby={titleId} sx={{ display: "flex", gap: 1.5, p: 2.5 }}>
      <Box sx={{ color: step.state === "done" ? "secondary.main" : "text.secondary", lineHeight: 0, pt: 0.25 }}>{icon[step.state]}</Box>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography id={titleId} component="h3" sx={{ fontWeight: 600, overflowWrap: "anywhere", color: open ? undefined : "text.secondary" }}>
          {step.title}
        </Typography>
        <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.5, mt: 0.5, color: "text.secondary" }}>
          <Typography variant="body2">{assignee(step.department, responsible)}</Typography>
          {step.module && <Typography variant="body2">{step.module.name}</Typography>}
          {open && <Typography variant="body2">{lightLabel[step.light]}</Typography>}
          {open && <DueDate task={{ status: "open", dueDate: step.dueDate }} />}
          {!open && (
            <Typography variant="body2">
              {step.state === "done" ? "erledigt von" : "entfällt, eingetragen von"} {step.closedBy?.displayName} am {formatDateTime(step.closedAt)}
            </Typography>
          )}
        </Stack>
        {open && (
          <Stack spacing={1} sx={{ mt: 1.5 }}>
            {step.instruction && <Typography sx={{ whiteSpace: "pre-line" }}>{step.instruction}</Typography>}
            {step.condition && (
              <Typography variant="body2" sx={{ fontStyle: "italic" }}>
                {step.condition}
              </Typography>
            )}
            {waiting && <Typography variant="body2">Wartet auf: {step.waitingFor.join(", ")}</Typography>}
            {step.claimedBy && <Typography variant="body2">{mine ? "Du kümmerst dich." : `${step.claimedBy.displayName} kümmert sich.`}</Typography>}
            {step.canAct && step.checksOwnWork && <Typography variant="body2">Du hast den Schritt davor selbst erledigt. Das muss eine andere Person prüfen.</Typography>}
          </Stack>
        )}
        {step.result && Object.keys(step.result).length > 0 && (
          <Box sx={{ mt: 1.5 }}>
            <ValueList fields={step.resultFields} values={step.result} />
          </Box>
        )}
        {((step.canAct && open) || step.canReopen) && (
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap", mt: 1.5 }}>
            {open && !step.checksOwnWork && (
              <Button size="small" variant="contained" disabled={waiting || pending} onClick={() => (step.resultFields.length > 0 ? ask(true) : onAction({ action: "complete" }))}>
                Erledigt
              </Button>
            )}
            {open && step.condition && (
              <Button size="small" variant="outlined" disabled={waiting || pending} onClick={() => onAction({ action: "skip" })}>
                Trifft nicht zu
              </Button>
            )}
            {open && (mine || !step.checksOwnWork) && (
              <Button size="small" disabled={pending} onClick={() => onAction({ action: mine ? "release" : "claim" })}>
                {mine ? "Zurückgeben" : step.claimedBy ? "Selbst übernehmen" : "Übernehmen"}
              </Button>
            )}
            {step.canReopen && (
              <Button size="small" disabled={pending} onClick={() => onAction({ action: "reopen" })}>
                Wieder öffnen
              </Button>
            )}
          </Stack>
        )}
        {!!error && !asking && (
          <Box sx={{ mt: 1.5 }}>
            <ErrorAlert error={error} />
          </Box>
        )}
        {asking && open && (
          <CompleteStepDialog
            step={step}
            channels={channels}
            pending={pending}
            error={error}
            onSubmit={(result) => onAction({ action: "complete", result, onSuccess: () => setAsking(false) })}
            onClose={() => ask(false)}
          />
        )}
      </Box>
    </Card>
  );
}
