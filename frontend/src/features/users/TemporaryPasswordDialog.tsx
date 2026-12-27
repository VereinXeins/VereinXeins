import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import type { UserWithTemporaryPassword } from "../../api/gen";

export function TemporaryPasswordDialog({ result, onClose }: { result: UserWithTemporaryPassword; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const password = result.temporaryPassword;

  if (password === undefined) {
    return (
      <Dialog open onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle>Konto aufgenommen</DialogTitle>
        <DialogContent>
          <Typography>
            <strong>{result.user.displayName}</strong> hatte schon ein Konto und meldet sich mit dem bisherigen Passwort an. Der Verein erscheint dort beim nächsten Laden der App.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={onClose}>
            Fertig
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  const copy = async () => {
    await navigator.clipboard.writeText(password);
    setCopied(true);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Vorläufiges Passwort</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>
            Gib dieses Passwort an <strong>{result.user.displayName}</strong> (Anmeldename <strong>{result.user.username}</strong>) weiter.
            Bei der ersten Anmeldung muss ein eigenes Passwort gesetzt werden.
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", p: 1.5, bgcolor: "action.hover", borderRadius: 1 }}>
            <Typography sx={{ fontFamily: "monospace", fontSize: "1.25rem", flexGrow: 1 }}>{password}</Typography>
            <IconButton aria-label="Passwort kopieren" onClick={() => void copy()}>
              <ContentCopyIcon />
            </IconButton>
          </Stack>
          {copied && <Alert severity="success">Kopiert.</Alert>}
          <Alert severity="warning">Das Passwort wird nur jetzt angezeigt.</Alert>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          Fertig
        </Button>
      </DialogActions>
    </Dialog>
  );
}
