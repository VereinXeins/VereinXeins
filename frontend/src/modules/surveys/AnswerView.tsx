import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import PersonSearchOutlinedIcon from "@mui/icons-material/PersonSearchOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { createLink, useNavigate } from "@tanstack/react-router";
import { Fragment } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey, SurveyAnswer, SurveyResults } from "../../api/gen";
import { getSurveyResultsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { UserAvatar } from "../../shared/UserAvatar";
import { AnswerValue } from "./AnswerValue";
import { itemNumber, pages } from "./form";
import { MemberSelect } from "./MemberSelect";
import { QuestionBox } from "./QuestionBox";
import { useAnswerAssignment } from "./useAnswerAssignment";

const LinkButton = createLink(Button);

export function AnswerView({ survey, answerId, responsible }: { survey: Survey; answerId: string; responsible: boolean }) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, surveyId: survey.id };
  const query = useQuery(getSurveyResultsOptions({ path }));
  const results = dataWhileAllowed(query);
  const index = results?.answers.findIndex((a) => a.id === answerId) ?? -1;
  const answer = results?.answers[index];
  const back = (
    <LinkButton to="/vereine/$tenantId/umfragen/$surveyId" params={path} startIcon={<ArrowBackIcon />} sx={{ alignSelf: "flex-start" }}>
      Gesamtes Ergebnis
    </LinkButton>
  );

  return (
    <Stack spacing={2}>
      <ErrorAlert error={query.error} />
      {query.isPending && <CircularProgress />}
      {results && !answer && <EmptyState icon={<PersonSearchOutlinedIcon />} title="Diese Antwort gibt es nicht" action={back} />}
      {results && answer && (
        <>
          {back}
          <Respondent survey={survey} results={results} index={index} answer={answer} responsible={responsible} />
          <AskedQuestions survey={survey} answer={answer} />
        </>
      )}
    </Stack>
  );
}

type RespondentProps = { survey: Survey; results: SurveyResults; index: number; answer: SurveyAnswer; responsible: boolean };

function Respondent({ survey, results, index, answer, responsible }: RespondentProps) {
  const { id: tenantId } = useTenant();
  const navigate = useNavigate();
  const assignment = useAnswerAssignment(survey, results, responsible);
  const { answers } = results;
  // Replaces the address, so going back leads to the whole result and not through everyone looked at.
  const show = (id: string | undefined) => {
    if (id) {
      assignment.reset();
      void navigate({ to: "/vereine/$tenantId/umfragen/$surveyId", params: { tenantId, surveyId: survey.id }, search: { antwort: id }, replace: true });
    }
  };

  return (
    <Card component="section" aria-label="Person">
      <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1, px: 2, py: 1.5, borderBottom: 1, borderColor: "divider" }}>
        <IconButton aria-label="Vorherige Antwort" disabled={index === 0} onClick={() => show(answers[index - 1]?.id)}>
          <ChevronLeftIcon />
        </IconButton>
        <Typography variant="body2" aria-live="polite" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
          Antwort {index + 1} von {answers.length}
        </Typography>
        <IconButton aria-label="Nächste Antwort" disabled={index === answers.length - 1} onClick={() => show(answers[index + 1]?.id)}>
          <ChevronRightIcon />
        </IconButton>
        <TextField
          select
          size="small"
          label="Zu einer Person springen"
          value={answer.id}
          onChange={(e) => show(e.target.value)}
          sx={{ ml: { sm: "auto" }, width: { xs: "100%", sm: 280 } }}
        >
          {answers.map((a, i) => (
            <MenuItem key={a.id} value={a.id}>
              {i + 1}. {a.name}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between", p: 3 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: "center", minWidth: 0 }}>
          <UserAvatar name={answer.name} size={52} />
          <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
            <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 1 }}>
              <Typography variant="h6" component="h2">
                {answer.name}
              </Typography>
              {!answer.counted && <Chip size="small" variant="outlined" label="zählt nicht" />}
            </Stack>
            <Typography variant="body2" color="textSecondary">
              {[answer.email, formatDateTime(answer.receivedAt)].filter(Boolean).join(" · ")}
            </Typography>
          </Box>
        </Stack>
        <Box sx={{ minWidth: { sm: 240 } }}>
          <Typography variant="caption" color="textSecondary" component="p" sx={{ mb: 0.5 }}>
            Zugeordnetes Mitglied
          </Typography>
          <MemberSelect answer={answer} assignment={assignment} />
        </Box>
      </Stack>
      {!answer.counted && (
        <Typography variant="body2" color="textSecondary" sx={{ px: 3, pb: 2.5 }}>
          Diese Person hat schon früher geantwortet. Gezählt wird nur die erste Antwort.
        </Typography>
      )}
      {Boolean(assignment.error) && (
        <Box sx={{ px: 3, pb: 2.5 }}>
          <ErrorAlert error={assignment.error} />
        </Box>
      )}
    </Card>
  );
}

function AskedQuestions({ survey: { items }, answer }: { survey: Survey; answer: SurveyAnswer }) {
  const values = Object.fromEntries(answer.values.map((v) => [v.questionId, v]));
  return pages(items, values).map(({ section, questions }) => (
    <Fragment key={section?.id ?? "start"}>
      {section && (
        <Typography variant="h6" component="h3" sx={{ pt: 1 }}>
          {section.title}
        </Typography>
      )}
      {questions.map((item) => (
        <QuestionBox key={item.id}>
          <Typography component={section ? "h4" : "h3"} sx={{ fontWeight: 600, mb: 1.5, overflowWrap: "anywhere" }}>
            {itemNumber(items, items.indexOf(item))}. {item.title}
          </Typography>
          <AnswerValue item={item} value={values[item.id]} />
        </QuestionBox>
      ))}
    </Fragment>
  ));
}
