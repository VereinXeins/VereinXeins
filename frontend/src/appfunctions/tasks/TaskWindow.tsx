import CloseIcon from "@mui/icons-material/Close";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import NotesIcon from "@mui/icons-material/Notes";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import type { Theme } from "@mui/material/styles";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { dataWhileAllowed, hasErrorCode } from "../../api/errors";
import type { TaskDetail, Tenant } from "../../api/gen";
import { getTaskOptions, listTaskLabelsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { screenReaderOnly } from "../../shared/screenReaderOnly";
import { canSeeTasks } from "./access";
import { findCardLink } from "./cardLink";
import { changesOf, settled, useField } from "./changes";
import { CommentsPanel } from "./CommentsPanel";
import { FieldProblem } from "./FieldProblem";
import { LabelChips } from "./LabelChips";
import { Section } from "./Section";
import { TaskSpaceProvider, useClubSpace, usePrivateSpace, useTaskSpace } from "./space";
import { StepsPanel } from "./StepsPanel";
import { TaskFacts } from "./TaskFacts";
import { LabelsSelect } from "./TaskFields";
import { useColumns } from "./useColumns";

/** The window of the card named in the address, over whatever page is open. */
export function TaskWindow() {
  const { karte } = useSearch({ strict: false });
  const { tenants, privateTenantId } = useMe();
  const [, tenantId, taskId] = /^([^.]+)\.([^.]+)$/.exec(karte ?? "") ?? [];
  const tenant = tenants.find((t) => t.id === tenantId && canSeeTasks(t));
  const open = !!taskId && (!!tenant || (!!privateTenantId && tenantId === privateTenantId));

  // The dialog gives the focus back to where it was. Behind a link from a message that was nowhere.
  const last = useRef<string>(undefined);
  useEffect(() => {
    if (open) {
      last.current = karte;
    } else if (last.current) {
      if (document.activeElement === document.body) {
        const link = findCardLink(document, last.current);
        // The card can be gone, because of a filter or in another tab.
        const heading = document.querySelector<HTMLElement>("main h1");
        if (link) {
          link.focus();
        } else if (heading) {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        }
      }
      last.current = undefined;
    }
  }, [open, karte]);

  if (!open) {
    return null;
  }
  return tenant ? <ClubCard key={karte} tenant={tenant} taskId={taskId} /> : <PrivateCard key={karte} taskId={taskId} />;
}

const ClubCard = ({ tenant, taskId }: { tenant: Tenant; taskId: string }) => (
  <TaskSpaceProvider value={useClubSpace(tenant)}>
    <Card place={tenant.name} taskId={taskId} />
  </TaskSpaceProvider>
);

const PrivateCard = ({ taskId }: { taskId: string }) => (
  <TaskSpaceProvider value={usePrivateSpace()}>
    <Card place="Privat" taskId={taskId} />
  </TaskSpaceProvider>
);

// Fields and sections mark what is only on the screen so far.
const unsaved = () => [...new Set([...document.querySelectorAll<HTMLElement>("[data-unsaved]")].map((field) => field.dataset.unsaved))];

/** Closes the window, but not over changes that are not saved. */
function useClosing(taskId: string) {
  const router = useRouter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const closing = useRef(false);

  const mayLeave = async () => {
    const focused = document.activeElement as HTMLElement | null;
    // Leaving a field saves it.
    flushSync(() => focused?.blur());
    await settled(queryClient, taskId, 2000);
    const texts = unsaved();
    if (texts.length === 0 || window.confirm(`Noch nicht gespeichert: ${texts.join(", ")}. Trotzdem schließen?`)) {
      return true;
    }
    focused?.focus();
    return false;
  };

  useBlocker({
    shouldBlockFn: async ({ current, next }) => {
      const signedOut = next.pathname === "/anmelden" || next.pathname === "/passwort";
      if (signedOut || (next.search as { karte?: string }).karte === (current.search as { karte?: string }).karte) {
        return false;
      }
      return closing.current || !(await mayLeave());
    },
    enableBeforeUnload: () => unsaved().length > 0 || queryClient.isMutating(changesOf(taskId)) > 0,
  });

  return async () => {
    if (closing.current) {
      return;
    }
    closing.current = true;
    if (!(await mayLeave())) {
      closing.current = false;
    } else if (router.state.location.state.overPage) {
      router.history.back({ ignoreBlocker: true });
    } else {
      await navigate({ to: ".", search: (current: object) => ({ ...current, karte: undefined }), replace: true, resetScroll: false, ignoreBlocker: true });
    }
  };
}

function Card({ place, taskId }: { place: string; taskId: string }) {
  const { tenantId = "", isPrivate } = useTaskSpace();
  const fullScreen = useMediaQuery((t: Theme) => t.breakpoints.down("md"));
  const query = useQuery(getTaskOptions({ path: { tenantId, taskId } }));
  const gone = ["not_found", "forbidden", "invalid"].some((code) => hasErrorCode(query.error, code));
  // What was typed in stays to be copied, and only for that what was last known of the task.
  const last = gone && query.data && unsaved().length > 0 ? { ...query.data, task: { ...query.data.task, canEdit: false } } : undefined;
  const detail = dataWhileAllowed(query) ?? last;
  const close = useClosing(taskId);
  // Otherwise a status would have its standard name first.
  const columns = useColumns();
  const goneAlert = gone && <Alert severity="info">Diese Aufgabe gibt es nicht mehr, oder du darfst sie nicht sehen.</Alert>;

  return (
    <Dialog
      open
      onClose={() => void close()}
      fullScreen={fullScreen}
      maxWidth={false}
      sx={{ "& .MuiDialog-container": { alignItems: "flex-start" } }}
      slotProps={{ paper: { sx: fullScreen ? { "&&": { m: 0, width: "100%", maxHeight: "none", border: 0, borderRadius: 0 } } : { width: 1040, maxWidth: "calc(100% - 64px)", overflow: "hidden" } } }}
    >
      <Stack
        data-color-scheme="dark"
        direction="row"
        spacing={1}
        sx={{ alignItems: "center", flexShrink: 0, pl: { xs: 2, md: 3 }, pr: 1, py: 0.5, color: "text.primary", bgcolor: "AppBar.defaultBg", borderBottom: 3, borderColor: "secondary.main" }}
      >
        {isPrivate && <LockOutlinedIcon fontSize="small" />}
        <Typography variant="body2" noWrap sx={{ flexGrow: 1, fontWeight: 600 }}>
          {place}
        </Typography>
        <SaveState taskId={taskId} />
        <IconButton color="inherit" aria-label="Schließen" onClick={() => void close()}>
          <CloseIcon />
        </IconButton>
      </Stack>
      {detail && !columns.isLoading ? (
        <Content detail={detail} gone={gone} problem={goneAlert || <ErrorAlert error={query.error ?? columns.error} />} />
      ) : (
        <DialogContent sx={{ py: 4 }}>
          <DialogTitle sx={screenReaderOnly}>Aufgabe</DialogTitle>
          {!query.error && <CircularProgress aria-label="Wird geladen" />}
          {goneAlert}
          {!gone && query.error && (
            <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
              <ErrorAlert error={query.error} />
              <Button variant="outlined" onClick={() => void query.refetch()}>
                Noch einmal versuchen
              </Button>
            </Stack>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

/** Failed changes speak up next to their field. */
function SaveState({ taskId }: { taskId: string }) {
  const [openedAt] = useState(() => Date.now());
  const changes = useMutationState({ filters: changesOf(taskId), select: ({ state }) => state }).filter((s) => s.submittedAt >= openedAt);
  const text = changes.some((s) => s.status === "pending") ? "Wird gespeichert …" : changes.at(-1)?.status === "success" ? "Gespeichert" : "";
  return (
    <Typography role="status" variant="body2" color="textSecondary" noWrap sx={{ flexShrink: 0 }}>
      {text}
    </Typography>
  );
}

function Content({ detail, gone, problem }: { detail: TaskDetail; gone: boolean; problem: ReactNode }) {
  const { task } = detail;
  const padding = { px: { xs: 2, md: 3 } };
  return (
    <DialogContent
      sx={{
        p: 0,
        display: "grid",
        alignContent: "start",
        gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 1fr) 320px" },
        gridTemplateRows: { md: "auto 1fr" },
        gridTemplateAreas: { md: '"head facts" "main facts"' },
      }}
    >
      <Stack spacing={2} sx={{ gridArea: { md: "head" }, ...padding, pt: { xs: 2, md: 2.5 }, pb: { xs: 2, md: 0 } }}>
        {problem}
        <Title detail={detail} />
        <Labels detail={detail} />
        {!task.area.active && <Alert severity="info">Der Bereich ist deaktiviert. Nur Admins sehen diese Aufgabe noch.</Alert>}
        {!task.canEdit && !gone && (
          <Typography variant="body2" color="textSecondary">
            Bearbeiten können diese Aufgabe die Zuständigen, die Person, die sie angelegt hat, und Admins. Du kannst unten einen Kommentar schreiben.
          </Typography>
        )}
      </Stack>
      {/* borderLeft and borderBlock reset the color at their breakpoint, so it has to be named there again. */}
      <Box sx={{ gridArea: { md: "facts" }, ...padding, py: 2.5, bgcolor: "background.default", borderLeft: { md: 1 }, borderBlock: { xs: 1, md: 0 }, borderColor: { xs: "divider", md: "divider" } }}>
        <TaskFacts detail={detail} gone={gone} />
      </Box>
      <Stack spacing={3} sx={{ gridArea: { md: "main" }, ...padding, py: 2.5 }}>
        <Description detail={detail} />
        <StepsPanel detail={detail} />
        <CommentsPanel detail={detail} />
      </Stack>
    </DialogContent>
  );
}

// Looks like text until it is pointed at or edited. Its text lines up with that around it.
const quiet = {
  width: "auto",
  mx: -1.5,
  "& .MuiOutlinedInput-root": { bgcolor: "transparent", px: 1.5, py: 0.75 },
  "& .MuiOutlinedInput-root:not(:hover, .Mui-focused, .Mui-error) .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" },
};

function Title({ detail }: { detail: TaskDetail }) {
  const field = useField(detail, ["title"]);
  const { title } = field.value;
  const trimmed = { title: title.trim() };
  if (!detail.task.canEdit && !field.changed) {
    return (
      <DialogTitle variant="h5" sx={{ p: 0, overflowWrap: "anywhere" }}>
        {detail.task.title}
      </DialogTitle>
    );
  }
  return (
    <div>
      <DialogTitle sx={screenReaderOnly}>{detail.task.title}</DialogTitle>
      <TextField
        fullWidth
        multiline
        data-unsaved={field.changed ? "Titel" : undefined}
        value={title}
        // Wraps, but stays one line.
        onChange={(e) => field.edit({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
        onBlur={() => (trimmed.title ? field.leave(trimmed) : field.discard())}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (trimmed.title) {
              field.save(trimmed);
            }
          }
          if (e.key === "Escape" && field.changed && !field.isPending) {
            e.stopPropagation();
            field.discard();
          }
        }}
        slotProps={{ htmlInput: { "aria-label": "Titel", maxLength: 300, readOnly: !detail.task.canEdit } }}
        sx={{ ...quiet, display: "flex", "& .MuiInputBase-input": { typography: "h5" } }}
      />
      <FieldProblem field={field} canEdit={detail.task.canEdit} show={(now) => now.task.title} />
    </div>
  );
}

const chipsLikeOnCard = { "& .MuiChip-root": { border: 0, bgcolor: "highlight", color: "text.primary" } };

const labelsLikeChips = {
  ...chipsLikeOnCard,
  "& .MuiOutlinedInput-root": { bgcolor: "transparent" },
  "& .MuiAutocomplete-root": { mx: -1 },
  "& .MuiInputLabel-shrink": { transform: "translate(8px, -9px) scale(0.75)" },
  "& .MuiOutlinedInput-root:not(:hover, .Mui-focused) .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" },
};

function Labels({ detail }: { detail: TaskDetail }) {
  const { task } = detail;
  const { tenantId = "", canManageLabels } = useTaskSpace();
  // Without the list nothing can be chosen, and the saved labels stay.
  const labels = useQuery({ ...listTaskLabelsOptions({ path: { tenantId } }), enabled: task.canEdit });
  const field = useField(detail, ["labelIds"]);
  if ((!task.canEdit && !field.changed) || !labels.data) {
    return (
      <>
        <ErrorAlert error={labels.error} />
        {task.labels.length > 0 && (
          <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: "wrap", ...chipsLikeOnCard }}>
            <LabelChips labels={task.labels} />
          </Stack>
        )}
      </>
    );
  }
  // Without those that were merged or deleted since they were chosen.
  const known = { labelIds: field.value.labelIds.filter((id) => [...labels.data, ...task.labels].some((l) => l.id === id)) };
  return (
    <Box data-unsaved={field.changed ? "Labels" : undefined} sx={field.value.labelIds.length > 0 ? labelsLikeChips : undefined}>
      <div inert={!task.canEdit}>
        <LabelsSelect size="small" labels={labels.data} own={task.labels} labelIds={field.value.labelIds} canManage={canManageLabels} onChange={(ids) => field.save({ labelIds: ids.toSorted() })} />
      </div>
      <FieldProblem field={{ ...field, save: () => field.save(known), replace: () => field.replace(known) }} canEdit={task.canEdit} show={(now) => now.task.labels.map((l) => l.name).join(", ") || "keine Labels"} />
    </Box>
  );
}

function Description({ detail }: { detail: TaskDetail }) {
  const field = useField(detail, ["description"]);
  const { description } = field.value;
  // An unsaved text stays to be copied, even if the right to edit is gone meanwhile.
  const { canEdit } = detail.task;
  const editable = canEdit || field.changed;
  if (!editable && !description) {
    return null;
  }
  return (
    <Section icon={<NotesIcon />} title="Beschreibung">
      {editable ? (
        <Stack useFlexGap spacing={1.5}>
          <TextField
            multiline
            minRows={description ? 1 : 3}
            placeholder="Details, Hintergrund, Links …"
            data-unsaved={field.changed ? "Beschreibung" : undefined}
            value={description}
            onChange={(e) => field.edit({ description: e.target.value })}
            slotProps={{ htmlInput: { "aria-label": "Beschreibung", maxLength: 20000, readOnly: !canEdit } }}
            sx={description ? quiet : { "& .MuiOutlinedInput-root": { bgcolor: "action.hover", px: 1.5, py: 1 } }}
          />
          <FieldProblem field={field} canEdit={canEdit} show={(now) => now.description || "keine Beschreibung"} />
          {canEdit && field.changed && !field.error && (
            <Stack direction="row" spacing={1}>
              <Button variant="contained" loading={field.isPending} onClick={() => field.save()}>
                Speichern
              </Button>
              <Button color="inherit" disabled={field.isPending} onClick={field.discard}>
                Abbrechen
              </Button>
            </Stack>
          )}
        </Stack>
      ) : (
        <Typography sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{description}</Typography>
      )}
    </Section>
  );
}
