import AddIcon from "@mui/icons-material/Add";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActions from "@mui/material/CardActions";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { Survey, SurveyStatus } from "../../api/gen";
import { listSurveysOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { departmentLabel, formatDate, targetGroupLabel } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { canCreateSurveys } from "./access";
import { StartDialog } from "./StartDialog";
import { SurveyDialog } from "./SurveyDialog";
import { ViewersDialog } from "./ViewersDialog";

const statusLabel: Record<SurveyStatus, string> = { draft: "Entwurf", running: "läuft", closed: "beendet" };

type Action = "edit" | "start" | "viewers";
type OpenDialog = { action: "create" } | { action: Action; survey: Survey };

export function SurveysPage() {
  const me = useMe();
  const tenant = useTenant();
  const surveys = useQuery(listSurveysOptions({ path: { tenantId: tenant.id } }));
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);

  return (
    <>
      <PageHeader
        title="Umfragen"
        description="Deine Umfragen und die, auf die du Zugriff bekommen hast."
        action={
          canCreateSurveys(tenant) && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ action: "create" })}>
              Umfrage anlegen
            </Button>
          )
        }
      />
      <Stack spacing={2}>
        <ErrorAlert error={surveys.error} />
        {surveys.isPending && <CircularProgress />}
        {surveys.data?.length === 0 && <Typography color="textSecondary">Noch keine Umfragen.</Typography>}
        {surveys.data?.map((s) => (
          <SurveyCard key={s.id} survey={s} tenantId={tenant.id} responsible={s.responsible.id === me.user.id} onAction={(action) => setDialog({ action, survey: s })} />
        ))}
      </Stack>
      {dialog?.action === "create" && <SurveyDialog onClose={close} />}
      {dialog?.action === "edit" && <SurveyDialog survey={dialog.survey} onClose={close} />}
      {dialog?.action === "start" && <StartDialog survey={dialog.survey} onClose={close} />}
      {dialog?.action === "viewers" && <ViewersDialog survey={dialog.survey} onClose={close} />}
    </>
  );
}

type SurveyCardProps = { survey: Survey; tenantId: string; responsible: boolean; onAction: (action: Action) => void };

function SurveyCard({ survey, tenantId, responsible, onAction }: SurveyCardProps) {
  const details = [
    `Ressort ${departmentLabel[survey.department]}`,
    `Verantwortlich: ${survey.responsible.displayName}`,
    survey.deadline && `Frist: ${formatDate(survey.deadline)}`,
    survey.status !== "draft" && `Antworten: ${survey.responded}`,
    survey.status !== "draft" && `Eingeladen: ${survey.participants}`,
    survey.viewers.length > 0 && `Zugriff: ${survey.viewers.map((v) => v.displayName).join(", ")}`,
  ].filter(Boolean);

  return (
    <Card>
      <CardContent>
        <Stack spacing={1.5}>
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="h6" component="h2">
              {survey.name}
            </Typography>
            <Chip size="small" variant="outlined" color={survey.status === "running" ? "primary" : "default"} label={statusLabel[survey.status]} />
            {survey.mandatory && <Chip size="small" variant="outlined" label="Pflicht" />}
            {survey.anonymous && <Chip size="small" variant="outlined" label="Anonym" />}
            {responsible && survey.dueReminder && <Chip size="small" color="secondary" label={`${survey.dueReminder}. Erinnerung fällig`} />}
          </Stack>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
            {survey.description}
          </Typography>
          <Typography variant="body2">
            {survey.multipleChoice ? "Mehrere Antworten möglich" : "Eine Antwort möglich"}: {survey.options.map((o) => o.label).join(" · ")}
          </Typography>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
            {survey.targetGroups.map((g) => (
              <Chip key={g} size="small" variant="outlined" label={targetGroupLabel[g]} />
            ))}
          </Stack>
          <Typography variant="body2" color="textSecondary">
            {details.join(" · ")}
          </Typography>
        </Stack>
      </CardContent>
      {(responsible || survey.status !== "draft") && (
        <CardActions>
          {survey.status !== "draft" && (
            <Button component={Link} to={`/vereine/${tenantId}/umfragen/${survey.id}`}>
              {responsible && survey.status === "running" ? "Verteilen und Ergebnis" : "Ergebnis"}
            </Button>
          )}
          {responsible && survey.status === "draft" && (
            <>
              <Button onClick={() => onAction("start")}>Starten</Button>
              <Button onClick={() => onAction("edit")}>Bearbeiten</Button>
            </>
          )}
          {responsible && <Button onClick={() => onAction("viewers")}>Zugriff</Button>}
        </CardActions>
      )}
    </Card>
  );
}
