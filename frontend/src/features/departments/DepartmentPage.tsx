import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link as RouterLink, useParams } from "@tanstack/react-router";

import { dataWhileAllowed } from "../../api/errors";
import type { DepartmentDetail } from "../../api/gen";
import { getDepartmentOptions, listPermissionsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { PageHeader } from "../../shared/PageHeader";
import { Panel } from "../../shared/Panel";
import { useTenant } from "../auth/session";
import { PermissionsEditor } from "./PermissionsEditor";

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
            description={shown.department.standard ? "Standardressort. Es kommt in Prozessen vor und behält deshalb seinen Namen; was es darf, bestimmt ihr." : "Eigenes Ressort eures Vereins."}
          />
          <Stack spacing={2.5}>
            {!shown.department.active && <Alert severity="info">Das Ressort ist inaktiv und gibt zurzeit keine Rechte. Was hier angehakt ist, gilt wieder, sobald ihr es aktiviert.</Alert>}
            <Box sx={{ display: "grid", gap: 2.5, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
              <Panel title="Rechte">
                <PermissionsEditor key={shown.department.key} detail={shown} catalog={catalog.data} />
              </Panel>
              <People detail={shown} />
            </Box>
          </Stack>
        </>
      )}
    </>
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
