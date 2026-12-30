import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { SurveyDistribution } from "../../api/gen";
import { canRepeat, latestRound } from "./mails";

type Props = { distribution: SurveyDistribution; repeating: boolean; onRepeat: (mailIds: string[]) => void };

export function InvitationStatus({ distribution, repeating, onRepeat }: Props) {
  const counts = latestRound(distribution.recipients);
  const failed = distribution.recipients.flatMap((r) => (!r.answered && r.mail?.status === "failed" ? [r.mail.id] : []));
  const notReached = distribution.recipients.filter((r) => !r.answered && r.mail && (r.mail.reminder ?? 0) === counts.reminder && canRepeat(r.mail)).length;
  const parts = [
    `${counts.sent} verschickt`,
    ...(counts.waiting ? [`${counts.waiting} warten`] : []),
    ...(counts.failed ? [`${counts.failed} fehlgeschlagen`] : []),
    ...(counts.dropped ? [`${counts.dropped} ohne E-Mail`] : []),
  ];
  return (
    <Stack spacing={1} role="status" sx={{ alignItems: "flex-start" }}>
      <Typography>
        <strong>{counts.reminder ? `${counts.reminder}. Erinnerung` : "Einladungen"} per E-Mail:</strong> {parts.join(" · ")}
      </Typography>
      {distribution.mailsPaused && (
        <Alert severity="warning" sx={{ alignSelf: "stretch" }}>
          Der Versand macht Pause, weil das Postfach eures Vereins nicht bereit ist. Ein Admin muss es unter „Kanäle“ prüfen und eine Testmail senden. Danach geht es von selbst weiter.
        </Alert>
      )}
      {notReached > 0 && (
        <Alert severity="info" sx={{ alignSelf: "stretch" }}>
          {notReached === 1 ? "1 Person hat" : `${notReached} Personen haben`} keine E-Mail bekommen. Bitte {counts.reminder ? "erinnere sie" : "lade sie"} über einen
          anderen eurer Kanäle{counts.reminder ? "" : " ein"}. „Nachricht kopieren“ liefert den Text, der Grund steht unten beim Namen.
        </Alert>
      )}
      {failed.length > 1 && (
        <Button size="small" variant="outlined" loading={repeating} onClick={() => onRepeat(failed)}>
          Alle fehlgeschlagenen erneut senden
        </Button>
      )}
    </Stack>
  );
}
