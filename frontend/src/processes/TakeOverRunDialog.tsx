import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";

import type { ProcessRun } from "../api/gen";
import { takeOverProcessRunMutation } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { DialogHeader } from "../shared/DialogHeader";
import { ErrorAlert } from "../shared/ErrorAlert";
import { useRunUpdates } from "./queries";

export function TakeOverRunDialog({ run, onClose }: { run: ProcessRun; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const updates = useRunUpdates();
  const takeOver = useMutation({
    ...takeOverProcessRunMutation(),
    ...updates,
    onSuccess: async (detail) => {
      await updates.onSuccess(detail);
      onClose();
    },
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogHeader icon={<AccountTreeOutlinedIcon />} title="Verantwortung übernehmen?" subtitle={run.title} />
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <ErrorAlert error={takeOver.error} />
          <Typography>
            Bisher ist {run.responsible.displayName} verantwortlich. Danach bist du es: Du änderst den Stichtag, schließt den Durchgang ab und erledigst die Schritte der verantwortlichen Person. Sprecht euch am besten vorher ab.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Zurück</Button>
        <Button variant="contained" loading={takeOver.isPending} onClick={() => takeOver.mutate({ path: { tenantId, runId: run.id }, body: { version: run.version } })}>
          Übernehmen
        </Button>
      </DialogActions>
    </Dialog>
  );
}
