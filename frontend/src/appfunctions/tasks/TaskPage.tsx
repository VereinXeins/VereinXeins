import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link, useCanGoBack, useParams, useRouter } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { TaskDetail, TaskPerson } from "../../api/gen";
import { getTaskOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate, formatDateTime } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { Panel } from "../../shared/Panel";
import { CommentsPanel } from "./CommentsPanel";
import { DueDate } from "./DueDate";
import { LabelChips } from "./LabelChips";
import { inChargeLabel, isClosed, isOverdue, priorityLabel } from "./labels";
import { useTaskSpace } from "./space";
import { StatusPanel } from "./StatusPanel";
import { StepsPanel } from "./StepsPanel";
import { TaskDialog } from "./TaskDialog";
import { useColumns } from "./useColumns";

export function TaskPage() {
  const { tenantId = "", isPrivate } = useTaskSpace();
  // Shared by the page of a club and the private one.
  const { taskId = "" } = useParams({ strict: false });
  const query = useQuery(getTaskOptions({ path: { tenantId, taskId } }));
  const detail = dataWhileAllowed(query);
  const [editing, setEditing] = useState(false);

  return (
    <>
      {isPrivate ? <BackButton fallback="/privat" label="Privat" /> : <BackButton fallback={`/vereine/${tenantId}/aufgaben`} label="Aufgaben" />}
      <ErrorAlert error={query.error} />
      {query.isPending && <CircularProgress />}
      {detail && (
        <>
          <PageHeader
            icon={isPrivate ? <LockOutlinedIcon titleAccess="Privat" /> : <TaskAltOutlinedIcon />}
            title={detail.task.title}
            description={isPrivate ? undefined : [detail.task.area.name, detail.task.office?.name].filter(Boolean).join(" · ")}
            action={
              detail.task.canEdit && (
                <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => setEditing(true)} sx={{ flexShrink: 0 }}>
                  Bearbeiten
                </Button>
              )
            }
          />
          <Stack spacing={2.5}>
            {!detail.task.area.active && <Alert severity="info">Der Bereich ist deaktiviert. Nur Admins sehen diese Aufgabe noch.</Alert>}
            {!detail.task.canEdit && (
              <Alert severity="info">Bearbeiten können diese Aufgabe die Zuständigen, die Person, die sie angelegt hat, und Admins. Du kannst unten einen Kommentar schreiben.</Alert>
            )}
            <Box sx={{ display: "grid", gap: 2.5, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
              <Stack spacing={2.5}>
                <StatusPanel task={detail.task} />
                {detail.description && (
                  <Panel title="Beschreibung">
                    <Typography sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{detail.description}</Typography>
                  </Panel>
                )}
                <StepsPanel detail={detail} />
              </Stack>
              <Facts detail={detail} />
            </Box>
            <CommentsPanel detail={detail} />
          </Stack>
          {editing && <TaskDialog detail={detail} onClose={() => setEditing(false)} />}
        </>
      )}
    </>
  );
}

function BackButton({ fallback, label }: { fallback: string; label: string }) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const props = { startIcon: <ArrowBackIcon />, sx: { mb: 2 } };
  return canGoBack ? (
    <Button {...props} onClick={() => router.history.back()}>
      Zurück
    </Button>
  ) : (
    <Button {...props} component={Link} to={fallback}>
      {label}
    </Button>
  );
}

function Facts({ detail: { task, createdBy, createdAt, closedAt } }: { detail: TaskDetail }) {
  const { isPrivate } = useTaskSpace();
  const { names } = useColumns();
  return (
    <Panel title="Auf einen Blick">
      <Stack component="dl" spacing={2} sx={{ m: 0 }}>
        <Fact label="Fällig am">
          <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            {task.dueDate ? formatDate(task.dueDate) : "ohne Frist"}
            {isOverdue(task) && <DueDate task={task} />}
          </Stack>
        </Fact>
        {!isPrivate && <Fact label="Zuständig">{inChargeLabel(task)}</Fact>}
        {!isPrivate && !(task.officeInCharge && isClosed(task.status)) && (
          <Fact label="Vertretung">
            <PersonName person={task.deputy} />
          </Fact>
        )}
        <Fact label="Priorität">{priorityLabel[task.priority]}</Fact>
        {task.labels.length > 0 && (
          <Fact label="Labels">
            <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: "wrap", mt: 0.5 }}>
              <LabelChips labels={task.labels} />
            </Stack>
          </Fact>
        )}
        <Fact label="Angelegt">
          {createdBy.displayName}, {formatDateTime(createdAt)}
        </Fact>
        {closedAt && <Fact label={names[task.status]}>{formatDateTime(closedAt)}</Fact>}
      </Stack>
    </Panel>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Typography component="dt" variant="body2" color="textSecondary">
        {label}
      </Typography>
      <Box component="dd" sx={{ m: 0, overflowWrap: "anywhere" }}>
        {children}
      </Box>
    </div>
  );
}

function PersonName({ person }: { person?: TaskPerson }) {
  if (!person) {
    return "niemand";
  }
  return person.hasAccess ? person.displayName : `${person.displayName} (kein Zugang mehr zum Bereich)`;
}
