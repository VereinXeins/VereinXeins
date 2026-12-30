import RocketLaunchOutlinedIcon from "@mui/icons-material/RocketLaunchOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Survey } from "../../api/gen";
import { listSurveysQueryKey, previewSurveyInvitationOptions, startSurveyMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { dayFromToday, defaultDays, minMandatoryDays } from "./deadline";
import { InvitationPreview } from "./InvitationPreview";

export function StartDialog({ survey, onClose }: { survey: Survey; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [deadline, setDeadline] = useState(() => dayFromToday(defaultDays));
  const earliest = dayFromToday(survey.mandatory ? minMandatoryDays : 0);
  const preview = useQuery({
    ...previewSurveyInvitationOptions({ path: { tenantId, surveyId: survey.id }, query: { deadline } }),
    enabled: deadline >= earliest,
    placeholderData: keepPreviousData,
    // The number of people and the mailbox may have changed since the dialog was open the last time.
    gcTime: 0,
  });
  const [wanted, setWanted] = useState(true);
  const sendMails = wanted && preview.data !== undefined && preview.data.ready && preview.data.reached > 0;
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
    start.mutate({ path: { tenantId, surveyId: survey.id }, body: { version: survey.version, deadline, sendMails: sendMails || undefined } });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<RocketLaunchOutlinedIcon />} title={`„${survey.name}“ starten`} subtitle="Frist festlegen und Mitglieder einladen" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={start.error ?? preview.error} />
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
            {!preview.isError && <InvitationPreview invitation={preview.data} anonymous={survey.anonymous} checked={sendMails} onChange={setWanted} />}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={start.isPending} disabled={deadline < earliest || preview.isPending}>
            {sendMails ? "Starten und einladen" : "Starten"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
