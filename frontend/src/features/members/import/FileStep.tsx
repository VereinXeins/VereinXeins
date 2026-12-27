import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useRef, useState } from "react";

import { FileError, readTable, type Table } from "./readTable";

export function FileStep({ onTable, onCancel }: { onTable: (table: Table) => void; onCancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string>();

  const read = async (file: File) => {
    setReading(true);
    setError(undefined);
    try {
      onTable(await readTable(file));
    } catch (e) {
      setError(e instanceof FileError ? e.message : "Die Datei konnte nicht geöffnet werden. Bitte lade die Seite neu und versuche es noch einmal.");
      setReading(false);
    }
  };

  return (
    <>
      <DialogContent>
        <Stack spacing={3}>
          <div>
            <Typography variant="h6" component="h3">
              Du hast schon eine Liste?
            </Typography>
            <Typography color="textSecondary" sx={{ mb: 2 }}>
              Wähle deine Excel-Datei (.xlsx) oder CSV-Datei aus. Gespeichert wird erst, wenn du am Ende zustimmst.
            </Typography>
            <Button variant="contained" size="large" startIcon={<UploadFileOutlinedIcon />} loading={reading} onClick={() => input.current?.click()}>
              Datei auswählen
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              aria-label="Datei mit Mitgliedern"
              accept=".xlsx,.xls,.csv,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Otherwise choosing the corrected file again would not count as a change.
                e.target.value = "";
                if (file) {
                  void read(file);
                }
              }}
            />
          </div>
          {error && <Alert severity="error">{error}</Alert>}
          <div>
            <Typography variant="h6" component="h3">
              Du fängst neu an?
            </Typography>
            <Typography color="textSecondary" sx={{ mb: 2 }}>
              Lade die Vorlage herunter, trage die Mitglieder in Excel ein und wähle die Datei danach hier aus.
            </Typography>
            <Button variant="outlined" startIcon={<DownloadOutlinedIcon />} href="/vorlagen/mitglieder.xlsx" download="Mitglieder-Vorlage.xlsx">
              Vorlage herunterladen
            </Button>
          </div>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Abbrechen</Button>
      </DialogActions>
    </>
  );
}
