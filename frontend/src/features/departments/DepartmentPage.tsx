import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link as RouterLink, useParams } from "@tanstack/react-router";
import { useState } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { DepartmentDetail, PermissionInfo } from "../../api/gen";
import { getDepartmentOptions, listPermissionsOptions, setDepartmentPermissionsMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { PageHeader } from "../../shared/PageHeader";
import { Panel } from "../../shared/Panel";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";
import { PermissionChecklist } from "./PermissionChecklist";
import { standardOf } from "./suggestions";

export function DepartmentPage() {
  const { id: tenantId } = useTenant();
  const { department } = useParams({ from: "/authed/vereine/$tenantId/ressorts/$department" });
  const detail = useQuery(getDepartmentOptions({ path: { tenantId, department } }));
  const catalog = useQuery(listPermissionsOptions({ path: { tenantId } }));
  const shown = dataWhileAllowed(detail);

  return (
    <>
      <Button component={RouterLink} to={`/vereine/${tenantId}/ressorts`} startIcon={<ArrowBackIcon />} sx={{ mb: 2 }}>
        Ressorts & Rechte
      </Button>
      <ErrorAlert error={detail.error ?? catalog.error} />
      {(detail.isPending || catalog.isPending) && <CircularProgress />}
      {shown && catalog.data && (
        <>
          <PageHeader
            icon={<BusinessCenterOutlinedIcon />}
            title={shown.department.name}
            description={shown.department.standard ? "Standardressort. Es kommt in Abläufen vor und behält deshalb seinen Namen; was es darf, bestimmt ihr." : "Eigenes Ressort eures Vereins."}
          />
          <Stack spacing={2.5}>
            {!shown.department.active && <Alert severity="info">Das Ressort ist inaktiv und gibt zurzeit keine Rechte. Was hier angehakt ist, gilt wieder, sobald ihr es aktiviert.</Alert>}
            <Box sx={{ display: "grid", gap: 2.5, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
              <Permissions key={shown.department.key} detail={shown} catalog={catalog.data} />
              <People detail={shown} />
            </Box>
          </Stack>
        </>
      )}
    </>
  );
}

function Permissions({ detail, catalog }: { detail: DepartmentDetail; catalog: PermissionInfo[] }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const path = { tenantId, department: detail.department.key };
  // The ticks replace the whole list, so they keep the version they started from: the page may reload underneath them.
  const [draft, setDraft] = useState<{ base: number; permissions: string[] }>();
  const edit = (permissions: string[]) => setDraft((d) => ({ base: d?.base ?? detail.department.version, permissions }));
  const value = draft?.permissions ?? detail.permissions;
  const names = (keys: string[]) => catalog.filter((p) => keys.includes(p.key)).map((p) => p.name);

  const saved = { version: draft?.base ?? detail.department.version, permissions: detail.permissions };
  const { version, latest, onError, forget } = useEditBase(saved, async () => {
    const now = await queryClient.fetchQuery({ ...getDepartmentOptions({ path }), staleTime: 0 });
    return { version: now.department.version, permissions: now.permissions };
  });
  const save = useMutation({
    ...setDepartmentPermissionsMutation(),
    onError,
    // The own permissions may have changed with it, and with them what the menu offers.
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      setDraft(undefined);
      forget();
    },
  });

  const discard = () => {
    setDraft(undefined);
    forget();
    save.reset();
  };

  const standard = detail.department.standard ? standardOf(catalog, detail.department.key) : undefined;
  const differing = standard ? catalog.filter((p) => value.includes(p.key) !== standard.includes(p.key)).length : 0;
  const changed = value.length !== detail.permissions.length || value.some((k) => !detail.permissions.includes(k));

  return (
    <Panel
      title="Rechte"
      action={
        standard && (
          <Button size="small" disabled={differing === 0} onClick={() => edit(standard)}>
            Auf Standard zurücksetzen
          </Button>
        )
      }
    >
      <Stack spacing={2.5}>
        <Typography color="textSecondary">
          Wer in diesem Ressort ist, darf, was hier angehakt ist. Das gilt auch für Admins: Sie verwalten Konten, Ressorts und Rechte, alles andere dürfen sie nur über ihre Ressorts.
        </Typography>
        {standard && <Typography role="status">{differing === 0 ? "Entspricht unserem Standard." : `Weicht in ${differing === 1 ? "einem Recht" : `${differing} Rechten`} von unserem Standard ab.`}</Typography>}
        <PermissionChecklist catalog={catalog} value={value} onChange={edit} standard={standard} />
        <ErrorAlert error={save.error} />
        {latest && <LatestState fields={{ Rechte: names(latest.permissions).join(", ") || "keine" }} />}
        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          {(changed || latest) && (
            <Button onClick={discard} disabled={save.isPending}>
              Verwerfen
            </Button>
          )}
          <Button variant="contained" disabled={!changed && !latest} loading={save.isPending} onClick={() => save.mutate({ path, body: { version, permissions: value } })}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </Stack>
      </Stack>
    </Panel>
  );
}

function People({ detail }: { detail: DepartmentDetail }) {
  const { id: tenantId } = useTenant();
  return (
    <Box role="group" aria-label="Personen">
      <Panel title="Personen">
        <Stack spacing={1.5}>
          {detail.people.length === 0 ? (
            <Typography color="textSecondary">Niemand ist in diesem Ressort.</Typography>
          ) : (
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {detail.people.map((p) => (
                <Typography key={p.id} component="li" sx={{ overflowWrap: "anywhere" }}>
                  {p.displayName}
                </Typography>
              ))}
            </Box>
          )}
          <Typography variant="body2" color="textSecondary">
            Wer in welchem Ressort ist, legt ihr unter{" "}
            <Link component={RouterLink} to={`/vereine/${tenantId}/konten`}>
              Konten
            </Link>{" "}
            fest.
          </Typography>
        </Stack>
      </Panel>
    </Box>
  );
}
