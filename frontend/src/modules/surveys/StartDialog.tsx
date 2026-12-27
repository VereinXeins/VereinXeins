import RocketLaunchOutlinedIcon from "@mui/icons-material/RocketLaunchOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Survey } from "../../api/gen";
import { listSurveysQueryKey, startSurveyMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { dayFromToday, defaultDays, minMandatoryDays } from "./deadline";

export function StartDialog({ survey, onClose }: { survey: Survey; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [deadline, setDeadline] = useState(() => dayFromToday(defaultDays));
  const earliest = dayFromToday(survey.mandatory ? minMandatoryDays : 0);
  const reload = () => queryClient.invalidateQueries({ queryKey: listSurveysQueryKey({ path: { tenantId } }) });
  const start = useMutation({
    ...startSurveyMutation(),
    onError: reload,
    onSuccess: async () => {
      await reload();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    start.mutate({ path: { tenantId, surveyId: survey.id }, body: { version: survey.version, deadline } });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<RocketLaunchOutlinedIcon />} title={`„${survey.name}“ starten`} subtitle="Danach kannst du den Link verteilen" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={start.error} />
            <Alert severity="info">
              Nach dem Start lassen sich Texte, Fragen, Teilnehmende und Frist nicht mehr ändern. Die Umfrage läuft bis zum Ende der Frist.
            </Alert>
            <TextField
              label="Frist bis Rückmeldung"
              type="date"
              required
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              helperText={survey.mandatory ? "Letzter Tag für Antworten. Bei Teilnahmepflicht frühestens 8 Tage nach dem Start." : "Letzter Tag für Antworten."}
              slotProps={{ htmlInput: { min: earliest }, inputLabel: { shrink: true } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={start.isPending} disabled={deadline < earliest}>
            Starten
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
