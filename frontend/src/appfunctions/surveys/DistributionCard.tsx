import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey } from "../../api/gen";
import { getSurveyDistributionOptions, recordSurveyReminderMutation, repeatSurveyMailsMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { UsedChannels } from "../../features/channels/UsedChannels";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { memberChannelLabel } from "../../shared/format";
import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";
import { InvitationStatus } from "./InvitationStatus";
import { ReminderSwitch } from "./ReminderSwitch";
import { canRepeat, mailLabel } from "./mails";
import { surveyLink, surveyMessage } from "./message";
import { useReloadSurvey } from "./queries";

export function DistributionCard({ survey }: { survey: Survey }) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, surveyId: survey.id };
  const query = useQuery({
    ...getSurveyDistributionOptions({ path }),
    refetchInterval: ({ state }) => (state.data?.recipients.some((r) => r.mail?.status === "waiting") && !state.data.mailsPaused ? 5000 : false),
  });
  const distribution = dataWhileAllowed(query);
  const [copied, setCopied] = useState<"message" | "link" | null>(null);
  const [notCopied, setNotCopied] = useState<string | null>(null);
  const reload = useReloadSurvey(path);
  const remind = useMutation({ ...recordSurveyReminderMutation(), onSuccess: reload, onError: reload });
  const repeat = useMutation({ ...repeatSurveyMailsMutation(), onSettled: reload });
  const repeatMails = (mailIds: string[]) => repeat.mutate({ path, body: { mailIds } });
  const invited = distribution?.recipients.some((r) => r.mail) ?? false;
  const due = survey.dueReminder;
  const link = distribution?.token && surveyLink(tenantId, distribution.token);
  const recipients = distribution?.recipients.filter((r) => !r.answered);
  const pages = usePages(recipients);

  const copy = async (what: "message" | "link", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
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
            {invited
              ? "Die App schreibt den Eingeladenen per E-Mail. Für alle anderen kopierst du die Nachricht oder den Link und verteilst sie über eure Kanäle."
              : "Kopiere die Nachricht oder den Link und verteile sie über eure Kanäle."}{" "}
            Der Link ist für alle gleich. Wer ihn kennt, kann antworten.
          </Typography>
          <UsedChannels />
          <ErrorAlert error={query.error ?? remind.error ?? repeat.error} />
          {invited && distribution && <InvitationStatus distribution={distribution} repeating={repeat.isPending} onRepeat={repeatMails} />}
          {survey.automaticReminders !== undefined && <ReminderSwitch survey={survey} />}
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
          {query.isPending && <CircularProgress />}
          {link && (
            <>
              <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                {link}
              </Typography>
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                <Button variant="contained" onClick={() => void copy("message", surveyMessage(survey, link, due !== undefined || (survey.automaticReminders === true && survey.lastReminder !== undefined)))}>
                  {copied === "message" ? "Kopiert" : "Nachricht kopieren"}
                </Button>
                <Button onClick={() => void copy("link", link)}>{copied === "link" ? "Kopiert" : "Link kopieren"}</Button>
              </Stack>
            </>
          )}
          {recipients?.length === 0 && <Typography>Von allen Eingeladenen ist eine Antwort zugeordnet.</Typography>}
          {recipients && recipients.length > 0 && (
            <>
              <Typography variant="body2" color="textSecondary">
                {survey.anonymous
                  ? "Die Umfrage ist anonym. Deshalb stehen hier immer alle Eingeladenen, auch wenn sie schon geantwortet haben."
                  : "Hier steht, wem noch keine Antwort zugeordnet ist. Prüfe vor einer Erinnerung die nicht zugeordneten Antworten unten."}
              </Typography>
              <PagedList label={survey.anonymous ? "Eingeladen" : "Ohne zugeordnete Antwort"} pager={pages.pager} variant="embedded">
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>{survey.anonymous ? "Eingeladen" : "Ohne zugeordnete Antwort"}</TableCell>
                      <TableCell>Kontakt</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {pages.rows.map((r) => (
                      <TableRow key={r.participantId}>
                        <TableCell>
                          {r.name}
                          {r.mail && (
                            <Typography variant="body2" color="textSecondary">
                              {mailLabel(r.mail)}
                            </Typography>
                          )}
                          {r.mail && !r.answered && canRepeat(r.mail) && (
                            <Button
                              size="small"
                              aria-label={`E-Mail an ${r.name} erneut senden`}
                              disabled={repeat.isPending}
                              onClick={() => r.mail && repeatMails([r.mail.id])}
                              sx={{ ml: -0.75 }}
                            >
                              Erneut senden
                            </Button>
                          )}
                        </TableCell>
                        <TableCell sx={{ color: "text.secondary" }}>
                          {r.guardianName && <div>Elternteil: {r.guardianName}</div>}
                          {r.email && <div>{r.email}</div>}
                          {r.phone && <div>{r.phone}</div>}
                          {r.preferredChannel && <div>Am liebsten: {memberChannelLabel[r.preferredChannel]}</div>}
                          {!r.guardianName && !r.email && !r.phone && "–"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </PagedList>
            </>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
