import LockResetIcon from "@mui/icons-material/LockReset";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { AccountPassword } from "../../api/gen";
import { resetAccountPasswordMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";

export function ResetPasswordDialog({ onClose, onReset }: { onClose: () => void; onReset: (result: AccountPassword) => void }) {
  const queryClient = useQueryClient();
  const [username, setUsername] = useState("");
  const reset = useMutation({
    ...resetAccountPasswordMutation(),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries();
      onClose();
      onReset(result);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    reset.mutate({ body: { username } });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<LockResetIcon />} title="Passwort zurücksetzen" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={reset.error} />
            <Typography color="textSecondary">
              Für Personen, die in mehreren Vereinen sind oder keinen Admin mehr erreichen. Alle Anmeldungen des Kontos werden beendet.
            </Typography>
            <TextField
              label="Anmeldename"
              autoFocus
              autoComplete="off"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              helperText="Meist die E-Mail-Adresse"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={reset.isPending} disabled={!username.trim()}>
            Zurücksetzen
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
