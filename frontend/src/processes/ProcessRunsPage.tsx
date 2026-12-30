import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import AddIcon from "@mui/icons-material/Add";
import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import FormControlLabel from "@mui/material/FormControlLabel";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { dataWhileAllowed } from "../api/errors";
import type { ProcessRun } from "../api/gen";
import { listProcessesOptions, listProcessRunsOptions } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { DueDate } from "../appfunctions/tasks/DueDate";
import { EmptyState } from "../shared/EmptyState";
import { ErrorAlert } from "../shared/ErrorAlert";
import { formatDate } from "../shared/format";
import { ListPage } from "../shared/ListPage";
import { PagedList } from "../shared/PagedList";
import { usePages } from "../shared/usePages";
import { useToday } from "../shared/useToday";
import { parseRunFilters, runsPath } from "./access";
import { assignee, runStateLabel } from "./labels";
import { StartRunDialog } from "./RunDialog";

export function ProcessRunsPage() {
  useToday();
  const { id: tenantId } = useTenant();
  const { beendet: includeClosed = false } = useSearch({ from: "/authed/vereine/$tenantId/prozesse" });
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const startable = useQuery(listProcessesOptions({ path: { tenantId } }));
  const query = useQuery(listProcessRunsOptions({ path: { tenantId }, query: { includeClosed } }));
  const runs = dataWhileAllowed(query);
  const canStart = !!startable.data?.length;

  return (
    <ListPage
      icon={<AccountTreeOutlinedIcon />}
      title="Prozesse"
      description="Was läuft gerade, und wer ist dran?"
      action={
        canStart && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setStarting(true)}>
            Prozess starten
          </Button>
        )
      }
    >
      <FormControlLabel
        control={
          <Switch
            color="secondary"
            checked={includeClosed}
            onChange={(e) => navigate({ to: "/vereine/$tenantId/prozesse", params: { tenantId }, search: parseRunFilters({ beendet: e.target.checked }), replace: true })}
          />
        }
        label="Beendete zeigen"
        sx={{ flexShrink: 0, alignSelf: "flex-start" }}
      />
      <ErrorAlert error={query.error ?? startable.error} />
      {query.isPending && <CircularProgress />}
      {runs?.length === 0 && (
        <EmptyState
          icon={<AccountTreeOutlinedIcon />}
          title={includeClosed ? "Noch keine Durchgänge" : "Gerade läuft nichts"}
          text={canStart ? "Starte einen Prozess, dann sehen alle beteiligten Ressorts ihre Schritte." : "Hier stehen Durchgänge, an denen eines deiner Ressorts beteiligt ist."}
        />
      )}
      {runs && runs.length > 0 && <PagedRuns key={String(includeClosed)} runs={runs} scrollKey={includeClosed ? "all" : "running"} />}
      {starting && startable.data && <StartRunDialog processes={startable.data} onClose={() => setStarting(false)} />}
    </ListPage>
  );
}

function PagedRuns({ runs, scrollKey }: { runs: ProcessRun[]; scrollKey: string }) {
  const { id: tenantId } = useTenant();
  const pages = usePages(runs);
  return (
    <PagedList label="Durchgänge" pager={pages.pager} scrollKey={scrollKey}>
      <List disablePadding>
        {pages.rows.map((r) => (
          <ListItem key={r.id} disablePadding divider sx={{ "&:last-child": { borderBottom: 0 } }}>
            <ListItemButton component={Link} to={`${runsPath(tenantId)}/${r.id}`} sx={{ display: "block", px: 2.5, py: 2 }}>
              <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.5 }}>
                <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere", mr: 0.5 }}>{r.title}</Typography>
                {r.state !== "running" && <Chip size="small" variant="outlined" label={runStateLabel[r.state]} />}
              </Stack>
              <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2.5, rowGap: 0.75, mt: 1, color: "text.secondary", "& svg": { fontSize: 18 } }}>
                <Typography variant="body2">{r.processName}</Typography>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                  <EventOutlinedIcon />
                  <Typography variant="body2">Stichtag {formatDate(r.eventDate)}</Typography>
                </Stack>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                  <PersonOutlinedIcon />
                  <Typography variant="body2">{r.responsible.displayName}</Typography>
                </Stack>
                {r.state !== "cancelled" && (
                  <Typography variant="body2">
                    {r.stepsClosed} von {r.stepsTotal} Schritten
                  </Typography>
                )}
              </Stack>
              {r.nextStep && (
                <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.75, mt: 1 }}>
                  <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                    Als Nächstes:{" "}
                    <Box component="span" sx={{ fontWeight: 600 }}>
                      {r.nextStep.title}
                    </Box>{" "}
                    ({assignee(r.nextStep.department, r.responsible)})
                  </Typography>
                  <DueDate task={{ status: "open", dueDate: r.nextStep.dueDate }} />
                </Stack>
              )}
            </ListItemButton>
          </ListItem>
        ))}
      </List>
    </PagedList>
  );
}
