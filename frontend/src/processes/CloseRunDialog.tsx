import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";

import type { ProcessRun } from "../api/gen";
import { closeProcessRunMutation } from "../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../features/auth/session";
import { DialogHeader } from "../shared/DialogHeader";
import { ErrorAlert } from "../shared/ErrorAlert";
import { useRunUpdates } from "./queries";

const texts = {
  completed: { title: "Durchgang abschließen?", text: "Danach lässt sich nichts mehr ändern. Das lässt sich nicht rückgängig machen.", action: "Durchgang abschließen" },
  cancelled: { title: "Durchgang abbrechen?", text: "Offene Schritte entfallen, Erledigtes bleibt sichtbar. Das lässt sich nicht rückgängig machen.", action: "Durchgang abbrechen" },
};

export function CloseRunDialog({ run, state, onClose }: { run: ProcessRun; state: keyof typeof texts; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const updates = useRunUpdates();
  const close = useMutation({
    ...closeProcessRunMutation(),
    ...updates,
    onSuccess: async (detail) => {
      await updates.onSuccess(detail);
      onClose();
    },
  });
  const { title, text, action } = texts[state];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogHeader icon={<AccountTreeOutlinedIcon />} title={title} subtitle={run.title} />
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <ErrorAlert error={close.error} />
          <Typography>{text}</Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Zurück</Button>
        <Button variant="contained" loading={close.isPending} onClick={() => close.mutate({ path: { tenantId, runId: run.id }, body: { version: run.version, state } })}>
          {action}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
