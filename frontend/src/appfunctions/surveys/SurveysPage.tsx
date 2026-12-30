import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import RocketLaunchOutlinedIcon from "@mui/icons-material/RocketLaunchOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import AddIcon from "@mui/icons-material/Add";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActions from "@mui/material/CardActions";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import type { Survey, SurveyStatus, Tenant } from "../../api/gen";
import { listSurveysOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useDepartments } from "../../features/departments/useDepartments";
import { formatDate, targetGroupLabel } from "../../shared/format";
import { ListPage } from "../../shared/ListPage";
import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";
import { canCreateSurveys, canStartSurvey } from "./access";
import { daysLeftLabel } from "./deadline";
import { statusLabel, type SurveyFilters } from "./filters";
import { ResponseCounts } from "./ResponseCounts";
import { StartDialog } from "./StartDialog";
import { statusIcon } from "./statusIcon";
import { SurveyStatusChip } from "./SurveyStatusChip";
import { ViewersDialog } from "./ViewersDialog";

type Action = "start" | "viewers";
type OpenDialog = { action: Action; survey: Survey };

export function SurveysPage() {
  const me = useMe();
  const tenant = useTenant();
  const filters: SurveyFilters = useSearch({ from: "/authed/vereine/$tenantId/umfragen" });
  const navigate = useNavigate();
  const query = useQuery(listSurveysOptions({ path: { tenantId: tenant.id } }));
  const surveys = query.data;
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);
  const show = (status?: SurveyStatus) => navigate({ to: "/vereine/$tenantId/umfragen", params: { tenantId: tenant.id }, search: { status }, replace: true });

  return (
    <ListPage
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
    >
      <ErrorAlert error={query.error} />
      {query.isPending && <CircularProgress />}
      {surveys?.length === 0 && (
        <EmptyState icon={<PollOutlinedIcon />} title="Noch keine Umfragen" text="Frag deine Mitglieder nach Zusagen, Terminen oder ihrer Meinung. Sie antworten über einen Link, ganz ohne Konto." />
      )}
      {surveys && surveys.length > 0 && (
        <>
          <StatusFilter surveys={surveys} selected={filters.status} onChange={show} />
          <SurveyList
            key={filters.status}
            scrollKey={filters.status}
            surveys={surveys.filter((s) => !filters.status || s.status === filters.status)}
            empty={
              <EmptyState
                icon={<PollOutlinedIcon />}
                title={`Keine Umfragen mit dem Status „${filters.status && statusLabel[filters.status]}“`}
                action={<Button onClick={() => show()}>Alle anzeigen</Button>}
              />
            }
            card={(s) => (
              <SurveyCard key={s.id} survey={s} tenant={tenant} responsible={s.responsible.id === me.user.id} onAction={(action) => setDialog({ action, survey: s })} />
            )}
          />
        </>
      )}
      {dialog?.action === "start" && <StartDialog survey={dialog.survey} onClose={close} />}
      {dialog?.action === "viewers" && <ViewersDialog survey={dialog.survey} onClose={close} />}
    </ListPage>
  );
}

const ALL = "all";

type StatusFilterProps = { surveys: Survey[]; selected: SurveyFilters["status"]; onChange: (status?: SurveyStatus) => void };

function StatusFilter({ surveys, selected, onChange }: StatusFilterProps) {
  const option = (value: SurveyStatus | typeof ALL, label: string, count: number, icon?: ReactNode) => (
    <ToggleButton key={value} value={value} sx={{ px: 1.75, gap: 0.75, whiteSpace: "nowrap", "& svg": { fontSize: 18 } }}>
      {icon}
      {label} ({count})
    </ToggleButton>
  );
  return (
    <Box sx={{ flexShrink: 0, overflowX: "auto" }}>
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="Nach Status filtern"
        value={selected ?? ALL}
        onChange={(_, value: SurveyStatus | typeof ALL | null) => value && onChange(value === ALL ? undefined : value)}
        sx={{ bgcolor: "background.paper" }}
      >
        {option(ALL, "Alle", surveys.length)}
        {(["draft", "running", "closed"] as const).map((status) => option(status, statusLabel[status], surveys.filter((s) => s.status === status).length, statusIcon[status]))}
      </ToggleButtonGroup>
    </Box>
  );
}

function SurveyList({ surveys, scrollKey, empty, card }: { surveys: Survey[]; scrollKey?: string; empty: ReactNode; card: (survey: Survey) => ReactNode }) {
  const pages = usePages(surveys, 10);
  if (surveys.length === 0) {
    return empty;
  }
  return (
    <PagedList label="Umfragen" pager={pages.pager} variant="stack" scrollKey={scrollKey}>
      <Stack spacing={2}>{pages.rows.map(card)}</Stack>
    </PagedList>
  );
}

const statusBorder: Record<SurveyStatus, string> = { draft: "divider", running: "secondary.main", closed: "primary.main" };

type SurveyCardProps = { survey: Survey; tenant: Tenant; responsible: boolean; onAction: (action: Action) => void };

function SurveyCard({ survey, tenant, responsible, onAction }: SurveyCardProps) {
  const departments = useDepartments(tenant.id);
  const started = survey.status !== "draft";
  const questions = survey.items.filter((i) => i.type !== "section");
  const facts = [
    { icon: <BusinessCenterOutlinedIcon />, text: `Ressort ${departments.nameOf(survey.department)}` },
    { icon: <PersonOutlinedIcon />, text: `Verantwortlich: ${survey.responsible.displayName}` },
    survey.deadline && {
      icon: <EventOutlinedIcon />,
      text: `Frist: ${formatDate(survey.deadline)}${survey.status === "running" ? ` (${daysLeftLabel(survey.deadline)})` : ""}`,
    },
    survey.viewers.length > 0 && { icon: <VisibilityOutlinedIcon />, text: `Zugriff: ${survey.viewers.map((v) => v.displayName).join(", ")}` },
  ].filter((fact) => !!fact);

  return (
    <Card sx={{ borderLeft: 4, borderColor: statusBorder[survey.status] }}>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start", justifyContent: "space-between" }}>
            <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1, minWidth: 0 }}>
              <Typography variant="h6" component="h2" sx={{ mr: 0.5, overflowWrap: "anywhere" }}>
                {survey.name}
              </Typography>
              {survey.mandatory && <Chip size="small" variant="outlined" label="Pflicht" />}
              {survey.anonymous && <Chip size="small" variant="outlined" label="Anonym" />}
              {responsible && survey.dueReminder && (
                <Chip size="small" variant="outlined" color="warning" icon={<NotificationsActiveOutlinedIcon />} label={`${survey.dueReminder}. Erinnerung fällig`} />
              )}
            </Stack>
            <SurveyStatusChip status={survey.status} />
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
