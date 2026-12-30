import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Survey } from "../../api/gen";
import {
  getSurveyOptions,
  listSurveysQueryKey,
  listSurveyViewerCandidatesOptions,
  updateSurveyViewersMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";

export function ViewersDialog({ survey, onClose }: { survey: Survey; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const candidates = useQuery(listSurveyViewerCandidatesOptions({ path: { tenantId, surveyId: survey.id } }));
  const [viewers, setViewers] = useState(survey.viewers);
  const { version, latest, onError } = useEditBase(survey, () =>
    queryClient.fetchQuery({ ...getSurveyOptions({ path: { tenantId, surveyId: survey.id } }), staleTime: 0 }),
  );
  const update = useMutation({
    ...updateSurveyViewersMutation(),
    onError,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: listSurveysQueryKey({ path: { tenantId } }) });
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ path: { tenantId, surveyId: survey.id }, body: { version, userIds: viewers.map((v) => v.id) } });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<VisibilityOutlinedIcon />} title={`Zugriff auf „${survey.name}“`} subtitle="Wer mitlesen darf" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={update.error ?? candidates.error} />
            {latest && <LatestState fields={{ Zugriff: latest.viewers.map((v) => v.displayName).join(", ") }} />}
            <Autocomplete
              multiple
              options={candidates.data ?? []}
              loading={candidates.isPending}
              getOptionLabel={(c) => c.displayName}
              getOptionKey={(c) => c.id}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              value={viewers}
              onChange={(_, selected) => setViewers(selected)}
              renderInput={(params) => (
                <TextField {...params} label="Personen" helperText="Sie sehen die Umfrage und später die Antworten mit Namen. Ändern können sie nichts." />
              )}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={update.isPending}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
