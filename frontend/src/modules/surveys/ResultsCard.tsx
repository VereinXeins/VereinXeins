import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import PersonSearchOutlinedIcon from "@mui/icons-material/PersonSearchOutlined";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { createLink } from "@tanstack/react-router";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey } from "../../api/gen";
import { getSurveyResultsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { downloadCsv } from "../../shared/csv";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { AnswersCard } from "./AnswersCard";
import { itemNumber } from "./form";
import { QuestionResults } from "./QuestionResults";
import { resultsCsv } from "./resultsCsv";

const LinkButton = createLink(Button);

export function ResultsCard({ survey, responsible }: { survey: Survey; responsible: boolean }) {
  const { id: tenantId } = useTenant();
  const query = useQuery(getSurveyResultsOptions({ path: { tenantId, surveyId: survey.id } }));
  const results = dataWhileAllowed(query);
  const firstAnswer = results?.answers[0];
  const unassigned = results?.answers.filter((a) => !a.member && a.counted) ?? [];

  return (
    <>
      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
              <Typography variant="h6" component="h2">
                {survey.status === "closed" ? "Ergebnis" : "Zwischenstand"}
              </Typography>
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                {results && results.counted > 0 && (
                  <Button startIcon={<DownloadOutlinedIcon />} onClick={() => downloadCsv(`Umfrage ${survey.name}`, resultsCsv(survey, results, responsible))}>
                    CSV herunterladen
                  </Button>
                )}
                {firstAnswer && (
                  <LinkButton
                    to="/vereine/$tenantId/umfragen/$surveyId"
                    params={{ tenantId, surveyId: survey.id }}
                    search={{ antwort: firstAnswer.id }}
                    variant="outlined"
                    startIcon={<PersonSearchOutlinedIcon />}
                  >
                    Einzelne Antworten ansehen
                  </LinkButton>
                )}
              </Stack>
            </Stack>
            <ErrorAlert error={query.error} />
            {query.isPending && <CircularProgress />}
            {results && (
              <>
                <Typography>
                  {survey.anonymous ? "Antworten" : "Gezählte Antworten"}: {results.counted}, eingeladen: {survey.participants}
                </Typography>
                <Typography variant="body2" color="textSecondary">
                  {survey.anonymous
                    ? "Die Umfrage ist anonym. Mehrfache Antworten derselben Person lassen sich nicht erkennen."
                    : "Name und E-Mail-Adresse sind selbst angegeben und nicht geprüft. Antwortet jemand mehrmals, zählt die erste Antwort. Antworten ohne Zuordnung zählen mit."}
                </Typography>
                {results.questions.map((q) => {
                  const index = survey.items.findIndex((i) => i.id === q.questionId);
                  const item = survey.items[index];
                  return item && <QuestionResults key={q.questionId} item={item} number={itemNumber(survey.items, index)} result={q} />;
                })}
                {results.missing && (
                  <div>
                    <Typography variant="subtitle1" component="h3">
                      Pflichtteilnahme ohne zugeordnete Antwort – bitte prüfen
                    </Typography>
                    <Typography variant="body2">{results.missing.join(", ") || "Niemand, allen ist eine Antwort zugeordnet."}</Typography>
                    {unassigned.length > 0 && (
                      <Typography variant="body2" sx={{ mt: 1 }}>
                        Nicht zugeordnete Antworten, die von diesen Personen sein können: {unassigned.map((a) => a.name).join(", ")}
                      </Typography>
                    )}
                  </div>
                )}
              </>
            )}
          </Stack>
        </CardContent>
      </Card>
      {results && results.answers.length > 0 && <AnswersCard survey={survey} results={results} responsible={responsible} />}
    </>
  );
}
