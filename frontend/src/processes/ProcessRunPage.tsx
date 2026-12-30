import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";

import { dataWhileAllowed } from "../api/errors";
import type { ProcessRunDetail } from "../api/gen";
import { actOnProcessStepMutation, getProcessRunOptions } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { ErrorAlert } from "../shared/ErrorAlert";
import { formatDate } from "../shared/format";
import { Meter } from "../shared/Meter";
import { PageHeader } from "../shared/PageHeader";
import { useToday } from "../shared/useToday";
import { runsPath } from "./access";
import { CloseRunDialog } from "./CloseRunDialog";
import { runStateLabel } from "./labels";
import { useRunUpdates } from "./queries";
import { EditRunDialog } from "./RunDialog";
import { StepCard } from "./StepCard";
import { TakeOverRunDialog } from "./TakeOverRunDialog";

export function ProcessRunPage() {
  useToday();
  const { id: tenantId } = useTenant();
  const { runId } = useParams({ from: "/authed/vereine/$tenantId/prozesse/$runId" });
  const query = useQuery(getProcessRunOptions({ path: { tenantId, runId } }));
  const detail = dataWhileAllowed(query);

  return (
    <>
      <Button startIcon={<ArrowBackIcon />} component={Link} to={runsPath(tenantId)} sx={{ mb: 2 }}>
        Alle Durchgänge
      </Button>
      <ErrorAlert error={query.error} />
      {query.isPending && <CircularProgress />}
      {detail && <RunContent detail={detail} />}
    </>
  );
}

function RunContent({ detail: { run, canManage, canTakeOver, steps } }: { detail: ProcessRunDetail }) {
  const { id: tenantId } = useTenant();
  const [dialog, setDialog] = useState<"edit" | "completed" | "cancelled" | "takeOver">();
  const act = useMutation({ ...actOnProcessStepMutation(), ...useRunUpdates() });
  const close = () => setDialog(undefined);

  return (
    <>
      <PageHeader
        icon={<AccountTreeOutlinedIcon />}
        title={run.title}
        description={`${run.processName} · Stichtag ${formatDate(run.eventDate)} · verantwortlich: ${run.responsible.displayName}`}
        action={
          (canManage || canTakeOver) && (
            <Stack direction="row" useFlexGap spacing={1} sx={{ flexShrink: 0, flexWrap: "wrap" }}>
              {canTakeOver && (
                <Button variant="outlined" onClick={() => setDialog("takeOver")}>
                  Verantwortung übernehmen
                </Button>
              )}
              {canManage && (
                <>
                  <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => setDialog("edit")}>
                    Bearbeiten
                  </Button>
                  <Button variant="outlined" onClick={() => setDialog("cancelled")}>
                    Abbrechen
                  </Button>
                  <Button variant="contained" disabled={run.stepsClosed < run.stepsTotal} onClick={() => setDialog("completed")}>
                    Abschließen
                  </Button>
                </>
              )}
            </Stack>
          )
        }
      />
      <Stack spacing={2.5}>
        {run.state !== "running" && <Alert severity="info">{runStateLabel[run.state]}. Hier lässt sich nichts mehr ändern.</Alert>}
        {run.state !== "cancelled" && (
          <div>
            <Typography variant="body2" sx={{ mb: 0.75 }}>
              {run.stepsClosed} von {run.stepsTotal} Schritten abgeschlossen
            </Typography>
            <Meter value={run.stepsClosed} max={run.stepsTotal} label="Fortschritt" />
          </div>
        )}
        <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.5 }}>
          {steps.map((step) => (
            <StepCard
              key={step.id}
              step={step}
              responsible={run.responsible}
              pending={act.isPending}
              error={act.variables?.path.stepId === step.id ? act.error : undefined}
              onAction={(action) => act.mutate({ path: { tenantId, runId: run.id, stepId: step.id }, body: { version: run.version, action } })}
            />
          ))}
        </Box>
      </Stack>
      {dialog === "takeOver" && <TakeOverRunDialog run={run} onClose={close} />}
      {dialog === "edit" && <EditRunDialog run={run} onClose={close} />}
      {(dialog === "completed" || dialog === "cancelled") && <CloseRunDialog run={run} state={dialog} onClose={close} />}
    </>
  );
}
