import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";

import type { Survey } from "../../api/gen";
import { setAutomaticRemindersMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate, formatDateTime } from "../../shared/format";
import { useReloadSurvey } from "./queries";

export function ReminderSwitch({ survey }: { survey: Survey }) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, surveyId: survey.id };
  const reload = useReloadSurvey(path);
  const change = useMutation({ ...setAutomaticRemindersMutation(), onSettled: reload });
  const active = survey.automaticReminders === true;
  const last = survey.lastReminder;
  const who = survey.anonymous ? "alle, weil die Umfrage anonym ist" : "alle ohne zugeordnete Antwort";
  const next = !active
    ? "Die App erinnert niemanden mehr. Fällige Erinnerungen verteilst du selbst."
    : survey.nextReminder
      ? `Die nächste geht am ${formatDate(survey.nextReminder)} morgens an ${who}.`
      : "Es kommt keine weitere.";

  return (
    <Box>
      <FormControlLabel
        control={
          <Switch
            checked={active}
            disabled={change.isPending}
            onChange={(e) => change.mutate({ path, body: { version: survey.version, active: e.target.checked } })}
          />
        }
        label="Automatisch erinnern"
      />
      <Typography variant="body2" color="textSecondary">
        {last && `${last.number}. Erinnerung vom ${formatDateTime(last.sentAt)}. `}
        {next}
      </Typography>
      <ErrorAlert error={change.error} />
    </Box>
  );
}
