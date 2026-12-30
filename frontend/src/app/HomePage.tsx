import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { dataWhileAllowed } from "../api/errors";
import { listMyProcessStepsOptions, listMyTasksOptions, listSurveysOptions } from "../api/gen/@tanstack/react-query.gen";
import { useMe } from "../features/auth/session";
import { OwnClubsPanel } from "../features/home/OwnClubsPanel";
import { canSeeSurveys } from "../appfunctions/surveys/access";
import { surveyEntries } from "../appfunctions/surveys/calendar";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { taskEntries } from "../appfunctions/tasks/calendar";
import { taskTodos } from "../appfunctions/tasks/todos";
import { canSeeProcesses } from "../processes/access";
import { stepEntries, stepTodos } from "../processes/todos";
import { formatLongDate } from "../shared/format";
import { HeroBanner } from "../shared/HeroBanner";
import { MonthCalendar } from "../shared/MonthCalendar";
import { Panel } from "../shared/Panel";
import { byDueDate } from "../shared/todo";
import { useToday } from "../shared/useToday";
import { NextUpPanel } from "./NextUpPanel";

export function HomePage() {
  const { user, tenants } = useMe();
  const today = useToday();
  const onlyTenant = tenants.length === 1 ? tenants[0] : undefined;
  const showClub = !onlyTenant;

  const seesSteps = tenants.some(canSeeProcesses);
  const surveyTenants = tenants.filter(canSeeSurveys);
  // Asked for without any such club too, because of the private tasks.
  const tasks = useQuery(listMyTasksOptions({ query: { includePrivate: true } }));
  const steps = useQuery({ ...listMyProcessStepsOptions(), enabled: seesSteps });
  const surveys = useQueries({ queries: surveyTenants.map((t) => listSurveysOptions({ path: { tenantId: t.id } })) });

  // Cached entries survive a failed refetch, but not the loss of access to their club.
  const myTasks = dataWhileAllowed(tasks)?.filter((task) => task.private || tenants.some((t) => t.id === task.tenant.id && canSeeTasks(t))) ?? [];
  const mySteps = dataWhileAllowed(steps)?.filter((step) => tenants.some((t) => t.id === step.tenant.id && canSeeProcesses(t))) ?? [];
  const todoSources = [tasks, ...(seesSteps ? [steps] : [])];
  const { now, waiting } = taskTodos(myTasks, showClub, today);
  const entries = [...taskEntries(myTasks, showClub), ...stepEntries(mySteps, showClub), ...surveys.flatMap((q, i) => surveyEntries(surveyTenants[i]!, dataWhileAllowed(q) ?? [], showClub))];
  const sources = [...todoSources, ...surveys];
  const failed = sources.some((q) => q.isError);
  const pending = sources.some((q) => q.isPending);

  return (
    <Stack spacing={3}>
      <HeroBanner title={`Hallo ${user.displayName}`} text={`Heute ist ${formatLongDate(today, today)}.`}>
        {onlyTenant && (
          <Button variant="contained" size="large" component={Link} to={`/vereine/${onlyTenant.id}/uebersicht`}>
            {onlyTenant.kind === "club" ? "Zu meinem Verein" : "Zu meinem Bezirk"}
          </Button>
        )}
      </HeroBanner>

      <NextUpPanel
        now={[...now, ...stepTodos(mySteps, showClub)].sort(byDueDate)}
        waiting={waiting}
        tasks={myTasks}
        pending={todoSources.some((q) => q.isPending)}
        error={todoSources.find((q) => q.error)?.error}
      />

      <Panel title="Kalender">
        {failed && (
          <Alert severity="error" sx={{ mb: 2 }}>
            Im Kalender fehlt gerade etwas. Bitte lade die Seite neu.
          </Alert>
        )}
        <MonthCalendar entries={entries} emptyText={pending ? "Wird geladen …" : failed ? "Hier konnte nichts geladen werden." : "In nächster Zeit steht nichts an."} />
      </Panel>

      <OwnClubsPanel />
    </Stack>
  );
}
