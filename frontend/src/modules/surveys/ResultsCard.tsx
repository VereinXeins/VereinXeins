import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey } from "../../api/gen";
import { getSurveyResultsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";

export function ResultsCard({ survey }: { survey: Survey }) {
  const { id: tenantId } = useTenant();
  const query = useQuery(getSurveyResultsOptions({ path: { tenantId, surveyId: survey.id } }));
  const results = dataWhileAllowed(query);
  const label = (id: string) => survey.options.find((o) => o.id === id)?.label;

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
                {results.answers.length} von {survey.participants} haben geantwortet.
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Antwortoption</TableCell>
                      <TableCell align="right">Anzahl</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {results.options.map((o) => (
                      <TableRow key={o.id}>
                        <TableCell>{o.label}</TableCell>
                        <TableCell align="right">{o.count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              {results.answers.length > 0 && (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Person</TableCell>
                        <TableCell>Antwort</TableCell>
                        <TableCell>Zeitpunkt</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {results.answers.map((a, i) => (
                        <TableRow key={i}>
                          <TableCell>{a.name}</TableCell>
                          <TableCell>{a.optionIds.map(label).join(", ")}</TableCell>
                          <TableCell sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>{formatDateTime(a.respondedAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
              {results.missing && (
                <div>
                  <Typography variant="subtitle1" component="h3">
                    Trotz Pflicht ohne Antwort
                  </Typography>
                  <Typography variant="body2">{results.missing.join(", ") || "Niemand, alle haben geantwortet."}</Typography>
                </div>
              )}
            </>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
