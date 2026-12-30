import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import AddIcon from "@mui/icons-material/Add";
import AssignmentLateOutlinedIcon from "@mui/icons-material/AssignmentLateOutlined";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { dataWhileAllowed } from "../api/errors";
import { listAreasOptions, listAuditEntriesQueryKey, listMembersOptions, listOfficesOptions, listSurveysOptions, listTasksOptions } from "../api/gen/@tanstack/react-query.gen";
import { AreaDialog } from "../features/areas/AreaDialog";
import { useMe, useTenant } from "../features/auth/session";
import { AttentionPanel, type AttentionItem } from "../features/dashboard/AttentionPanel";
import { RecentChangesPanel } from "../features/dashboard/RecentChangesPanel";
import { TargetGroupsPanel } from "../features/dashboard/TargetGroupsPanel";
import { canEditMembers, canSeeMembers } from "../features/members/access";
import { MemberDialog } from "../features/members/MemberDialog";
import { isSetupOpen, setupPath } from "../features/setup/access";
import { SetupCard } from "../features/setup/SetupCard";
import { canCreateSurveys, canSeeSurveys } from "../appfunctions/surveys/access";
import { surveyAttention } from "../appfunctions/surveys/attention";
import { RunningSurveysPanel } from "../appfunctions/surveys/RunningSurveysPanel";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { filterTasks } from "../appfunctions/tasks/filters";
import { canSeeProcesses } from "../processes/access";
import { ErrorAlert } from "../shared/ErrorAlert";
import { membershipLabel } from "../shared/format";
import { HeroBanner } from "../shared/HeroBanner";
import { can } from "../shared/permissions";
import { StatTile } from "../shared/StatTile";
import { MyTasksPanel } from "./MyTasksPanel";

export function DashboardPage() {
  const me = useMe();
  const tenant = useTenant();
  const path = { tenantId: tenant.id };
  const base = `/vereine/${tenant.id}`;
  const isAdmin = tenant.admin;
  const managesAreas = can(tenant, "areas.manage");
  const seesMembers = canSeeMembers(tenant);
  const seesSurveys = canSeeSurveys(tenant);
  const [dialog, setDialog] = useState<"member" | "area" | null>(null);
  const queryClient = useQueryClient();
  const close = () => {
    setDialog(null);
    void queryClient.invalidateQueries({ queryKey: listAuditEntriesQueryKey({ path }) });
  };

  const areas = useQuery(listAreasOptions({ path }));
  const activeAreas = areas.data?.filter((a) => a.active) ?? [];
  const officeQueries = useQueries({ queries: activeAreas.map((a) => listOfficesOptions({ path: { ...path, areaId: a.id } })) });
  const members = useQuery({ ...listMembersOptions({ path }), enabled: seesMembers });
  const surveys = useQuery({ ...listSurveysOptions({ path }), enabled: seesSurveys });
  const seesTasks = canSeeTasks(tenant);
  const tasks = useQuery({ ...listTasksOptions({ path }), enabled: seesTasks });
  // The same as the filter the hint leads to, without ideas, which nobody has to do yet.
  const orphaned = seesTasks ? filterTasks(dataWhileAllowed(tasks) ?? [], { person: "niemand" }).filter((t) => t.status !== "idea").length : 0;

  const queries = [areas, ...officeQueries, ...(seesMembers ? [members] : []), ...(seesSurveys ? [surveys] : []), ...(seesTasks ? [tasks] : [])];
  const officesLoaded = areas.isSuccess && officeQueries.every((q) => q.isSuccess);
  const offices = officeQueries.flatMap((q) => q.data ?? []);
  const vacant = officesLoaded ? offices.filter((o) => !o.holder) : [];
  const activeMembers = seesMembers ? members.data?.filter((m) => m.active) : undefined;

  const attentionQueries = [...(managesAreas ? [areas, ...officeQueries] : []), ...(seesSurveys ? [surveys] : []), ...(seesTasks ? [tasks] : [])];
  const attentionState = attentionQueries.some((q) => q.isError) ? "failed" : attentionQueries.some((q) => q.isPending) ? "pending" : "complete";
  const attention: AttentionItem[] = seesSurveys ? surveyAttention(tenant, me.user.id, surveys.data ?? []) : [];
  if (managesAreas && vacant.length > 0) {
    attention.push({
      key: "vacant-offices",
      icon: <PersonOffOutlinedIcon />,
      title: vacant.length === 1 ? "1 Amt ist unbesetzt" : `${vacant.length} Ämter sind unbesetzt`,
      text: vacant.map((o) => o.name).join(", "),
      to: `${base}/bereiche`,
    });
  }
  if (orphaned > 0) {
    attention.push({
      key: "orphaned-tasks",
      icon: <AssignmentLateOutlinedIcon />,
      title: orphaned === 1 ? "1 Aufgabe ohne Zuständige" : `${orphaned} Aufgaben ohne Zuständige`,
      text: "Darum kümmert sich gerade niemand.",
      to: `${base}/aufgaben`,
      search: { person: "niemand" },
    });
  }

  const setupOpen = isSetupOpen(tenant);

  return (
    <Stack spacing={3}>
      <HeroBanner overline={membershipLabel(tenant)} title={tenant.name}>
        {seesSurveys && canCreateSurveys(tenant) && (
          <Button variant={setupOpen ? "outlined" : "contained"} startIcon={<AddIcon />} component={Link} to={`${base}/umfragen/neu`}>
            Umfrage anlegen
          </Button>
        )}
        {canEditMembers(tenant) && (
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog("member")}>
            Mitglied anlegen
          </Button>
        )}
        {managesAreas && (
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog("area")}>
            Bereich anlegen
          </Button>
        )}
      </HeroBanner>

      <ErrorAlert error={queries.find((q) => q.error)?.error} />

      {setupOpen && <SetupCard />}

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(auto-fit, minmax(210px, 1fr))" } }}>
        {seesMembers && <StatTile icon={<GroupsOutlinedIcon />} label="Mitglieder" hint="aktiv" value={activeMembers?.length} to={`${base}/mitglieder`} />}
        {seesSurveys && (
          <StatTile
            icon={<PollOutlinedIcon />}
            label="Umfragen"
            hint="laufen gerade"
            value={surveys.data?.filter((s) => s.status === "running").length}
            to={`${base}/umfragen`}
          />
        )}
        <StatTile
          icon={<BadgeOutlinedIcon />}
          label="Ämter"
          hint={officesLoaded ? `${vacant.length} unbesetzt` : undefined}
          value={officesLoaded ? offices.length : undefined}
          to={`${base}/bereiche`}
        />
        <StatTile icon={<AccountTreeOutlinedIcon />} label="Bereiche" hint="aktiv" value={areas.isSuccess ? activeAreas.length : undefined} to={`${base}/bereiche`} />
      </Box>

      <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 3fr) minmax(0, 2fr)" } }}>
        <Stack spacing={3}>
          {(seesTasks || canSeeProcesses(tenant)) && <MyTasksPanel />}
          <AttentionPanel items={attention} state={attentionState} />
          {surveys.data && seesSurveys && <RunningSurveysPanel tenantId={tenant.id} surveys={surveys.data} />}
        </Stack>
        <Stack spacing={3}>
          {activeMembers && activeMembers.length > 0 && <TargetGroupsPanel members={activeMembers} />}
          {can(tenant, "audit.read") && <RecentChangesPanel tenantId={tenant.id} />}
        </Stack>
      </Box>

      {isAdmin && !setupOpen && (
        <Button component={Link} to={`${base}/${setupPath}`} sx={{ alignSelf: "flex-start" }}>
          Ersteinrichtung noch einmal öffnen
        </Button>
      )}

      {dialog === "member" && <MemberDialog onClose={close} />}
      {dialog === "area" && <AreaDialog onClose={close} />}
    </Stack>
  );
}
