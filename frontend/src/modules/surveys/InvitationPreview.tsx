import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";

import type { SurveyInvitation } from "../../api/gen";
import { formatDate } from "../../shared/format";
import { unreachedLabel } from "./mails";

type Props = { invitation?: SurveyInvitation; anonymous: boolean; checked: boolean; onChange: (checked: boolean) => void };

// Nobody sends mails without having seen the text and how many people get it.
export function InvitationPreview({ invitation, anonymous, checked, onChange }: Props) {
  if (!invitation) {
    return <CircularProgress size={24} />;
  }
  if (!invitation.ready) {
    return (
      <Alert severity="info">
        Du verteilst den Link selbst. Damit die App Einladungen per E-Mail verschickt, muss ein Admin unter „Kanäle“ E-Mail einschalten, das Postfach einrichten und eine Testmail senden.
      </Alert>
    );
  }
  return (
    <Stack spacing={1}>
      <FormControlLabel
        control={<Switch checked={checked} disabled={invitation.reached === 0} onChange={(e) => onChange(e.target.checked)} />}
        label="Einladungen und Erinnerungen per E-Mail verschicken"
      />
      <Box sx={{ typography: "body2", color: "text.secondary" }}>
        <div>{invitation.reached === 1 ? "1 Person bekommt eine E-Mail" : `${invitation.reached} Personen bekommen eine E-Mail`}</div>
        {invitation.unreached.map((u) => (
          <div key={u.reason}>{unreachedLabel(u.reason, u.count)}</div>
        ))}
      </Box>
      {checked && invitation.reminderDays.length > 0 && (
        <Typography variant="body2" color="textSecondary">
          Erinnerungen gehen automatisch am {invitation.reminderDays.map((d) => formatDate(d)).join(" und am ")} morgens an{" "}
          {anonymous ? "alle, weil die Umfrage anonym ist" : "alle ohne zugeordnete Antwort"}. Du kannst sie jederzeit anhalten.
        </Typography>
      )}
      {checked && (
        <Box role="region" aria-label="Vorschau der E-Mail" tabIndex={0} sx={{ border: 1, borderColor: "divider", borderRadius: "12px", p: 2, maxHeight: 260, overflow: "auto" }}>
          <Typography variant="caption" color="textSecondary">
            Beispiel, jede Person bekommt ihre eigene E-Mail
          </Typography>
          <Typography sx={{ fontWeight: 600, mb: 1, overflowWrap: "anywhere" }}>{invitation.subject}</Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
            {invitation.text}
          </Typography>
          {invitation.reminderDays.length > 0 && (
            <>
              <Typography sx={{ fontWeight: 600, mt: 2, mb: 1 }}>Erinnerung</Typography>
              <Typography variant="body2" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
                {invitation.reminderText}
              </Typography>
            </>
          )}
        </Box>
      )}
    </Stack>
  );
}
