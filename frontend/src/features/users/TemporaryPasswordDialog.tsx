import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import KeyOutlinedIcon from "@mui/icons-material/KeyOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import { DialogHeader } from "../../shared/DialogHeader";

// Without a password the account existed before and keeps its own.
export type IssuedPassword = { displayName: string; username: string; temporaryPassword?: string };

export function TemporaryPasswordDialog({ issued, onClose }: { issued: IssuedPassword; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const password = issued.temporaryPassword;

  if (password === undefined) {
    return (
      <Dialog open onClose={onClose} fullWidth maxWidth="xs">
        <DialogHeader icon={<KeyOutlinedIcon />} title="Konto aufgenommen" />
        <DialogContent>
          <Typography>
            <strong>{issued.displayName}</strong> hatte schon ein Konto und meldet sich mit dem bisherigen Passwort an. Der Verein erscheint dort beim nächsten Laden der App.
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
      <DialogHeader icon={<KeyOutlinedIcon />} title="Vorläufiges Passwort" />
      <DialogContent>
        <Stack spacing={2}>
          <Typography>
            Gib dieses Passwort an <strong>{issued.displayName}</strong> (Anmeldename <strong>{issued.username}</strong>) weiter.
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
