import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import AddIcon from "@mui/icons-material/Add";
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

import { listAreasOptions, listAuditEntriesQueryKey, listMembersOptions, listOfficesOptions, listSurveysOptions } from "../api/gen/@tanstack/react-query.gen";
import { AreaDialog } from "../features/areas/AreaDialog";
import { useMe, useTenant } from "../features/auth/session";
import { AttentionPanel, type AttentionItem } from "../features/dashboard/AttentionPanel";
import { RecentChangesPanel } from "../features/dashboard/RecentChangesPanel";
import { SetupPanel, type SetupStep } from "../features/dashboard/SetupPanel";
import { TargetGroupsPanel } from "../features/dashboard/TargetGroupsPanel";
import { canEditMembers, canSeeMembers } from "../features/members/access";
import { MemberDialog } from "../features/members/MemberDialog";
import { canCreateSurveys, canSeeSurveys } from "../modules/surveys/access";
import { surveyAttention } from "../modules/surveys/attention";
import { RunningSurveysPanel } from "../modules/surveys/RunningSurveysPanel";
import { canSeeTasks } from "../modules/tasks/access";
import { MyTasksPanel } from "../modules/tasks/MyTasksPanel";
import { ErrorAlert } from "../shared/ErrorAlert";
import { roleLabel, tenantKindLabel } from "../shared/format";
import { HeroBanner } from "../shared/HeroBanner";
import { StatTile } from "../shared/StatTile";

export function DashboardPage() {
  const me = useMe();
  const tenant = useTenant();
  const path = { tenantId: tenant.id };
  const base = `/vereine/${tenant.id}`;
  const isAdmin = tenant.role === "admin";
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

  const queries = [areas, ...officeQueries, ...(seesMembers ? [members] : []), ...(seesSurveys ? [surveys] : [])];
  const officesLoaded = areas.isSuccess && officeQueries.every((q) => q.isSuccess);
  const offices = officeQueries.flatMap((q) => q.data ?? []);
  const vacant = officesLoaded ? offices.filter((o) => !o.holder) : [];
  const activeMembers = seesMembers ? members.data?.filter((m) => m.active) : undefined;

  const attentionQueries = [...(isAdmin ? [areas, ...officeQueries] : []), ...(seesSurveys ? [surveys] : [])];
  const attentionState = attentionQueries.some((q) => q.isError) ? "failed" : attentionQueries.some((q) => q.isPending) ? "pending" : "complete";
  const attention: AttentionItem[] = seesSurveys ? surveyAttention(tenant, me.user.id, surveys.data ?? []) : [];
  if (isAdmin && vacant.length > 0) {
    attention.push({
      key: "vacant-offices",
      icon: <PersonOffOutlinedIcon />,
      title: vacant.length === 1 ? "1 Amt ist unbesetzt" : `${vacant.length} Ämter sind unbesetzt`,
      text: vacant.map((o) => o.name).join(", "),
      to: `${base}/bereiche`,
    });
  }

  const steps: SetupStep[] = [
    { label: "Bereiche anlegen", done: activeAreas.length > 0, to: `${base}/bereiche` },
    { label: "Ein Amt besetzen", done: offices.some((o) => o.holder), to: `${base}/bereiche` },
    { label: "Mitglieder anlegen", done: !!activeMembers?.length, to: `${base}/mitglieder` },
  ];

  return (
    <Stack spacing={3}>
      <HeroBanner overline={`${tenantKindLabel[tenant.kind]} · ${roleLabel[tenant.role]}`} title={tenant.name}>
        {seesSurveys && canCreateSurveys(tenant) && (
          <Button variant="contained" startIcon={<AddIcon />} component={Link} to={`${base}/umfragen/neu`}>
            Umfrage anlegen
          </Button>
        )}
        {canEditMembers(tenant) && (
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog("member")}>
            Mitglied anlegen
          </Button>
        )}
        {isAdmin && (
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog("area")}>
            Bereich anlegen
          </Button>
        )}
      </HeroBanner>

      <ErrorAlert error={queries.find((q) => q.error)?.error} />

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

      {isAdmin && officesLoaded && members.isSuccess && steps.some((s) => !s.done) && <SetupPanel steps={steps} />}

      <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 3fr) minmax(0, 2fr)" } }}>
        <Stack spacing={3}>
          {canSeeTasks(tenant) && <MyTasksPanel />}
          <AttentionPanel items={attention} state={attentionState} />
          {surveys.data && seesSurveys && <RunningSurveysPanel tenantId={tenant.id} surveys={surveys.data} />}
        </Stack>
        <Stack spacing={3}>
          {activeMembers && activeMembers.length > 0 && <TargetGroupsPanel members={activeMembers} />}
          {isAdmin && <RecentChangesPanel tenantId={tenant.id} />}
        </Stack>
      </Box>

      {dialog === "member" && <MemberDialog onClose={close} />}
      {dialog === "area" && <AreaDialog onClose={close} />}
    </Stack>
  );
}
