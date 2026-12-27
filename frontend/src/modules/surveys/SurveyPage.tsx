import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";

import { getSurveyOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { DistributionCard } from "./DistributionCard";
import { ResultsCard } from "./ResultsCard";

export function SurveyPage() {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const { surveyId } = useParams({ from: "/authed/vereine/$tenantId/umfragen/$surveyId" });
  const { data: survey, error, isPending } = useQuery(getSurveyOptions({ path: { tenantId, surveyId } }));

  return (
    <>
      <Button component={Link} to={`/vereine/${tenantId}/umfragen`} startIcon={<ArrowBackIcon />} sx={{ mb: 2 }}>
        Alle Umfragen
      </Button>
      <ErrorAlert error={error} />
      {isPending && <CircularProgress />}
      {survey && (
        <>
          <PageHeader title={survey.name} description={survey.deadline && `Frist: ${formatDate(survey.deadline)}`} />
          <Stack spacing={2}>
            <Typography sx={{ whiteSpace: "pre-line" }}>{survey.description}</Typography>
            {survey.status === "draft" && <Typography color="textSecondary">Die Umfrage ist noch nicht gestartet.</Typography>}
            {survey.status === "running" && survey.responsible.id === me.user.id && <DistributionCard survey={survey} />}
            {survey.status !== "draft" && <ResultsCard survey={survey} />}
          </Stack>
        </>
      )}
    </>
  );
}
