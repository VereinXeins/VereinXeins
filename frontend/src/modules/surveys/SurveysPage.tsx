import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import RocketLaunchOutlinedIcon from "@mui/icons-material/RocketLaunchOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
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

import type { Survey, SurveyStatus, Tenant } from "../../api/gen";
import { listSurveysOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { departmentLabel, formatDate, targetGroupLabel } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { TablePager } from "../../shared/TablePager";
import { usePages } from "../../shared/usePages";
import { canCreateSurveys, canStartSurvey } from "./access";
import { daysLeftLabel } from "./deadline";
import { ResponseCounts } from "./ResponseCounts";
import { StartDialog } from "./StartDialog";
import { ViewersDialog } from "./ViewersDialog";

const statusLabel: Record<SurveyStatus, string> = { draft: "Entwurf", running: "läuft", closed: "beendet" };

type Action = "start" | "viewers";
type OpenDialog = { action: Action; survey: Survey };

export function SurveysPage() {
  const me = useMe();
  const tenant = useTenant();
  const surveys = useQuery(listSurveysOptions({ path: { tenantId: tenant.id } }));
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const pages = usePages(surveys.data, 10);
  const close = () => setDialog(null);

  return (
    <>
      <PageHeader
        icon={<PollOutlinedIcon />}
        title="Umfragen"
        description="Deine Umfragen und die, auf die du Zugriff bekommen hast."
        action={
          canCreateSurveys(tenant) && (
            <Button component={Link} to={`/vereine/${tenant.id}/umfragen/neu`} variant="contained" startIcon={<AddIcon />}>
              Umfrage anlegen
            </Button>
          )
        }
      />
      <Stack spacing={2}>
        <ErrorAlert error={surveys.error} />
        {surveys.isPending && <CircularProgress />}
        {surveys.data?.length === 0 && (
          <EmptyState icon={<PollOutlinedIcon />} title="Noch keine Umfragen" text="Frag deine Mitglieder nach Zusagen, Terminen oder ihrer Meinung. Sie antworten über einen Link, ganz ohne Konto." />
        )}
        {pages.rows.map((s) => (
          <SurveyCard key={s.id} survey={s} tenant={tenant} responsible={s.responsible.id === me.user.id} onAction={(action) => setDialog({ action, survey: s })} />
        ))}
        <TablePager {...pages.pager} />
      </Stack>
      {dialog?.action === "start" && <StartDialog survey={dialog.survey} onClose={close} />}
      {dialog?.action === "viewers" && <ViewersDialog survey={dialog.survey} onClose={close} />}
    </>
  );
}

type SurveyCardProps = { survey: Survey; tenant: Tenant; responsible: boolean; onAction: (action: Action) => void };

function SurveyCard({ survey, tenant, responsible, onAction }: SurveyCardProps) {
  const started = survey.status !== "draft";
  const questions = survey.items.filter((i) => i.type !== "section");
  const facts = [
    { icon: <BusinessCenterOutlinedIcon />, text: `Ressort ${departmentLabel[survey.department]}` },
    { icon: <PersonOutlinedIcon />, text: `Verantwortlich: ${survey.responsible.displayName}` },
    survey.deadline && {
      icon: <EventOutlinedIcon />,
      text: `Frist: ${formatDate(survey.deadline)}${survey.status === "running" ? ` (${daysLeftLabel(survey.deadline)})` : ""}`,
    },
    survey.viewers.length > 0 && { icon: <VisibilityOutlinedIcon />, text: `Zugriff: ${survey.viewers.map((v) => v.displayName).join(", ")}` },
  ].filter((fact) => !!fact);

  return (
    <Card>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="h6" component="h2" sx={{ mr: 0.5, overflowWrap: "anywhere" }}>
              {survey.name}
            </Typography>
            <Chip
              size="small"
              variant={survey.status === "draft" ? "outlined" : "filled"}
              color={survey.status === "running" ? "secondary" : survey.status === "closed" ? "primary" : "default"}
              label={statusLabel[survey.status]}
            />
            {survey.mandatory && <Chip size="small" variant="outlined" label="Pflicht" />}
            {survey.anonymous && <Chip size="small" variant="outlined" label="Anonym" />}
            {responsible && survey.dueReminder && (
              <Chip size="small" variant="outlined" color="warning" icon={<NotificationsActiveOutlinedIcon />} label={`${survey.dueReminder}. Erinnerung fällig`} />
            )}
          </Stack>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
            {survey.description}
          </Typography>
          {started && <ResponseCounts survey={survey} />}
          <Typography variant="body2">
            {questions.length === 1 ? "1 Frage" : `${questions.length} Fragen`}: {questions.map((q) => q.title).join(" · ")}
          </Typography>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
            {survey.targetGroups.map((g) => (
              <Chip key={g} size="small" variant="outlined" color="secondary" label={targetGroupLabel[g]} />
            ))}
          </Stack>
          <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: 3, rowGap: 1, color: "text.secondary" }}>
            {facts.map(({ icon, text }) => (
              <Stack key={text} direction="row" spacing={0.75} sx={{ alignItems: "center", "& svg": { fontSize: 18 } }}>
                {icon}
                <Typography variant="body2">{text}</Typography>
              </Stack>
            ))}
          </Stack>
        </Stack>
      </CardContent>
      {(responsible || started) && (
        <CardActions sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
          {started && (
            <Button component={Link} to={`/vereine/${tenant.id}/umfragen/${survey.id}`}>
              {responsible && survey.status === "running" ? "Verteilen und Ergebnis" : "Ergebnis"}
            </Button>
          )}
          {responsible && survey.status === "draft" && (
            <>
              {canStartSurvey(tenant, survey) && (
                <Button variant="outlined" startIcon={<RocketLaunchOutlinedIcon />} onClick={() => onAction("start")}>
                  Starten
                </Button>
              )}
              {canCreateSurveys(tenant) && (
                <Button component={Link} to={`/vereine/${tenant.id}/umfragen/${survey.id}/bearbeiten`}>
                  Bearbeiten
                </Button>
              )}
            </>
          )}
          {responsible && <Button onClick={() => onAction("viewers")}>Zugriff</Button>}
        </CardActions>
      )}
    </Card>
  );
}
