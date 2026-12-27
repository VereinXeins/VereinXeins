import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey, SurveyRecipient, SurveyResults } from "../../api/gen";
import { assignSurveyAnswerMutation, getSurveyDistributionOptions, getSurveyResultsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { TablePager } from "../../shared/TablePager";
import { usePages } from "../../shared/usePages";
import { itemNumber, valueText } from "./form";
import { useReloadSurvey } from "./queries";
import { QuestionResults } from "./QuestionResults";

export function ResultsCard({ survey, responsible }: { survey: Survey; responsible: boolean }) {
  const { id: tenantId } = useTenant();
  const query = useQuery(getSurveyResultsOptions({ path: { tenantId, surveyId: survey.id } }));
  const results = dataWhileAllowed(query);
  const unassigned = results?.answers.filter((a) => !a.member && a.counted) ?? [];

  return (
    <Card>
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="h6" component="h2">
            {survey.status === "closed" ? "Ergebnis" : "Zwischenstand"}
          </Typography>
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
              {results.answers.length > 0 && <AnswerTable survey={survey} results={results} responsible={responsible} />}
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
  );
}

function distinctName(person: SurveyRecipient, all: SurveyRecipient[]): string {
  const namesakes = all.filter((p) => p.name === person.name);
  if (namesakes.length === 1) {
    return person.name;
  }
  const details = [`${namesakes.indexOf(person) + 1}`, person.guardianName && `Elternteil ${person.guardianName}`, person.email, person.phone];
  return `${person.name} (${details.filter(Boolean).join(", ")})`;
}

function AnswerTable({ survey, results, responsible }: { survey: Survey; results: SurveyResults; responsible: boolean }) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, surveyId: survey.id };
  const distribution = useQuery({ ...getSurveyDistributionOptions({ path }), enabled: responsible });
  const people = dataWhileAllowed(distribution)?.recipients;
  const reload = useReloadSurvey(path);
  const assign = useMutation({ ...assignSurveyAnswerMutation(), onSuccess: reload, onError: reload });
  const questions = survey.items.filter((i) => i.type !== "section");
  const pages = usePages(results.answers);

  return (
    <>
      <ErrorAlert error={assign.error} />
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Angegeben</TableCell>
              <TableCell>Mitglied</TableCell>
              <TableCell>Antwort</TableCell>
              <TableCell>Zeitpunkt</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {pages.rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell>
                  {a.name}
                  {a.email && (
                    <Typography variant="body2" color="textSecondary">
                      {a.email}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  {responsible && people ? (
                    <TextField
                      select
                      size="small"
                      fullWidth
                      sx={{ minWidth: 180 }}
                      value={a.member?.participantId ?? ""}
                      disabled={assign.isPending}
                      onChange={(e) =>
                        assign.mutate({
                          path: { ...path, answerId: a.id },
                          body: { version: results.version, participantId: e.target.value || undefined },
                        })
                      }
                      slotProps={{ select: { displayEmpty: true, SelectDisplayProps: { "aria-label": `Mitglied zur Antwort von ${a.name}` } } }}
                    >
                      <MenuItem value="">Nicht zugeordnet</MenuItem>
                      {people.map((p) => (
                        <MenuItem key={p.participantId} value={p.participantId}>
                          {distinctName(p, people)}
                        </MenuItem>
                      ))}
                    </TextField>
                  ) : (
                    (a.member?.name ?? "Nicht zugeordnet")
                  )}
                </TableCell>
                <TableCell>
                  {questions.map((item) => {
                    const value = a.values.find((v) => v.questionId === item.id);
                    return (
                      value && (
                        <Typography key={item.id} variant="body2" sx={{ overflowWrap: "anywhere" }}>
                          {questions.length > 1 && `${item.title} `}
                          {questions.length > 1 ? <strong>{valueText(item, value)}</strong> : valueText(item, value)}
                        </Typography>
                      )
                    );
                  })}
                  {!a.counted && <Chip size="small" variant="outlined" label="zählt nicht" />}
                </TableCell>
                <TableCell sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>{formatDateTime(a.receivedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePager {...pages.pager} />
    </>
  );
}
