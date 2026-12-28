import SwitchAccountOutlinedIcon from "@mui/icons-material/SwitchAccountOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";

import { DialogHeader } from "../../shared/DialogHeader";
import { useAccountChanged } from "./accountGuard";
import { useMe } from "./session";

export function AccountChangedDialog({ onReload = () => window.location.assign("/") }: { onReload?: () => void }) {
  const { user } = useMe();
  return (
    <Dialog open={useAccountChanged()} maxWidth="xs" fullWidth>
      <DialogHeader icon={<SwitchAccountOutlinedIcon />} title="Anderes Konto angemeldet" />
      <DialogContent>
        <DialogContentText sx={{ pt: 2 }}>
          Diese Seite gehört noch zum Konto {user.displayName}. In diesem Browser ist inzwischen ein anderes Konto angemeldet, zum Beispiel in einem zweiten Tab. Von hier aus wird deshalb nichts mehr
          gespeichert.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onReload}>
          Mit dem neuen Konto weiter
        </Button>
      </DialogActions>
    </Dialog>
  );
}
