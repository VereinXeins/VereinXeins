import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey } from "../../api/gen";
import {
  getSurveyQueryKey,
  getSurveyResultsQueryKey,
  listSurveyInvitationsOptions,
  listSurveyInvitationsQueryKey,
  listSurveysQueryKey,
  recordSurveyReminderMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { surveyLink, surveyMessage } from "./message";

export function DistributionCard({ survey }: { survey: Survey }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const path = { tenantId, surveyId: survey.id };
  const invitations = useQuery(listSurveyInvitationsOptions({ path }));
  const open = dataWhileAllowed(invitations)?.open;
  const [copied, setCopied] = useState<string | null>(null);
  const [notCopied, setNotCopied] = useState<string | null>(null);
  const reload = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getSurveyQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: getSurveyResultsQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: listSurveyInvitationsQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: listSurveysQueryKey({ path: { tenantId } }) }),
    ]);
  const remind = useMutation({ ...recordSurveyReminderMutation(), onSuccess: reload, onError: reload });
  const due = survey.dueReminder;

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setNotCopied(null);
    } catch {
      setCopied(null);
      setNotCopied(text);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="h6" component="h2">
            Verteilen
          </Typography>
          <Typography variant="body2" color="textSecondary">
            Die App verschickt nichts selbst. Kopiere für jede Person die Nachricht oder den Link und schicke sie über WhatsApp oder E-Mail. Jeder
            Link gehört zu genau einer Person.
          </Typography>
          <ErrorAlert error={invitations.error ?? remind.error} />
          {due && (
            <Alert
              severity="info"
              action={
                <Button
                  color="inherit"
                  size="small"
                  loading={remind.isPending}
                  onClick={() => remind.mutate({ path, body: { number: due } })}
                  sx={{ whiteSpace: "nowrap" }}
                >
                  Als erinnert markieren
                </Button>
              }
            >
              Die {due}. Erinnerung ist fällig. „Nachricht kopieren“ liefert jetzt den Erinnerungstext.
            </Alert>
          )}
          {notCopied && (
            <Alert severity="warning" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              Kopieren hat nicht geklappt. Bitte markiere den Text selbst:{"\n\n"}
              {notCopied}
            </Alert>
          )}
          {invitations.isPending && <CircularProgress />}
          {open?.length === 0 && <Typography>Alle haben geantwortet.</Typography>}
          {open && open.length > 0 && (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Noch keine Antwort</TableCell>
                    <TableCell>Kontakt</TableCell>
                    <TableCell align="right" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {open.map((i) => {
                    const link = surveyLink(tenantId, i.token);
                    return (
                      <TableRow key={i.token}>
                        <TableCell>{i.name}</TableCell>
                        <TableCell sx={{ color: "text.secondary" }}>
                          {i.guardianName && <div>Elternteil: {i.guardianName}</div>}
                          {i.email && <div>{i.email}</div>}
                          {i.phone && <div>{i.phone}</div>}
                          {!i.guardianName && !i.email && !i.phone && "–"}
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                          <Button
                            size="small"
                            aria-label={`Nachricht für ${i.name} kopieren`}
                            onClick={() => void copy(`m${i.token}`, surveyMessage(survey, i, link, due !== undefined))}
                          >
                            {copied === `m${i.token}` ? "Kopiert" : "Nachricht kopieren"}
                          </Button>
                          <Button size="small" aria-label={`Link für ${i.name} kopieren`} onClick={() => void copy(`l${i.token}`, link)}>
                            {copied === `l${i.token}` ? "Kopiert" : "Link kopieren"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
