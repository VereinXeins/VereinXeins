import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useId, useState } from "react";

import { dataWhileAllowed } from "../api/errors";
import type { ProcessRunDetail } from "../api/gen";
import { actOnProcessStepMutation, getProcessRunOptions } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { channelInfo } from "../features/channels/channels";
import { ErrorAlert } from "../shared/ErrorAlert";
import { formatDate } from "../shared/format";
import { Meter } from "../shared/Meter";
import { PageHeader } from "../shared/PageHeader";
import { useToday } from "../shared/useToday";
import { runsPath } from "./access";
import { CloseRunDialog } from "./CloseRunDialog";
import { ValueList } from "./fields";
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

function RunContent({ detail }: { detail: ProcessRunDetail }) {
  const { run, canManage, canTakeOver, steps, inputFields, inputs, foreseenChannels, availableChannels } = detail;
  const { id: tenantId } = useTenant();
  const inputsId = useId();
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
        {run.state === "running" && foreseenChannels.length > 0 && availableChannels.length === 0 && (
          <Alert severity="warning">
            Euer Verein nutzt keinen der Kanäle, die dieser Prozess vorsieht ({foreseenChannels.map((channel) => channelInfo[channel].name).join(", ")}). Admins schalten unter „Kanäle“ ein, was ihr nutzt.
          </Alert>
        )}
        {inputFields.length > 0 && (
          <Card component="section" aria-labelledby={inputsId} sx={{ p: 2.5 }}>
            <Typography id={inputsId} component="h2" sx={{ fontWeight: 600, mb: 1 }}>
              Angaben
            </Typography>
            <ValueList fields={inputFields} values={inputs} showEmpty />
          </Card>
        )}
        <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.5 }}>
          {steps.map((step) => (
            <StepCard
              key={step.id}
              step={step}
              responsible={run.responsible}
              channels={availableChannels}
              pending={act.isPending}
              error={act.variables?.path.stepId === step.id ? act.error : undefined}
              onForgetError={act.reset}
              onAction={({ action, result, onSuccess }) => act.mutate({ path: { tenantId, runId: run.id, stepId: step.id }, body: { version: run.version, action, result } }, { onSuccess })}
            />
          ))}
        </Box>
      </Stack>
      {dialog === "takeOver" && <TakeOverRunDialog run={run} onClose={close} />}
      {dialog === "edit" && <EditRunDialog detail={detail} onClose={close} />}
      {(dialog === "completed" || dialog === "cancelled") && <CloseRunDialog run={run} state={dialog} onClose={close} />}
    </>
  );
}
