import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "@tanstack/react-router";

import { dataWhileAllowed } from "../../api/errors";
import { getSurveyOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { AnswerView } from "./AnswerView";
import { DistributionCard } from "./DistributionCard";
import type { AnswerSearch } from "./filters";
import { ResultsCard } from "./ResultsCard";
import { SurveyStatusChip } from "./SurveyStatusChip";

export function SurveyPage() {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const { surveyId } = useParams({ from: "/authed/vereine/$tenantId/umfragen/$surveyId" });
  const { antwort }: AnswerSearch = useSearch({ from: "/authed/vereine/$tenantId/umfragen/$surveyId" });
  const query = useQuery(getSurveyOptions({ path: { tenantId, surveyId } }));
  const survey = dataWhileAllowed(query);
  const responsible = survey?.responsible.id === me.user.id;

  return (
    <>
      <Button component={Link} to={`/vereine/${tenantId}/umfragen`} startIcon={<ArrowBackIcon />} sx={{ mb: 2 }}>
        Alle Umfragen
      </Button>
      <ErrorAlert error={query.error} />
      {query.isPending && <CircularProgress />}
      {survey && (
        <>
          <PageHeader
            icon={<PollOutlinedIcon />}
            title={survey.name}
            description={survey.deadline && `Frist: ${formatDate(survey.deadline)}`}
            action={
              <div>
                <SurveyStatusChip status={survey.status} />
              </div>
            }
          />
          {antwort && survey.status !== "draft" ? (
            <AnswerView survey={survey} answerId={antwort} responsible={responsible} />
          ) : (
            <Stack spacing={2}>
              <Typography sx={{ whiteSpace: "pre-line" }}>{survey.description}</Typography>
              {survey.status === "draft" && <Typography color="textSecondary">Die Umfrage ist noch nicht gestartet.</Typography>}
              {survey.status === "running" && responsible && <DistributionCard survey={survey} />}
              {survey.status !== "draft" && <ResultsCard survey={survey} responsible={responsible} />}
            </Stack>
          )}
        </>
      )}
    </>
  );
}
