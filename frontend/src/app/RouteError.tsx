import ErrorOutlineOutlinedIcon from "@mui/icons-material/ErrorOutlineOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";

import { EmptyState } from "../shared/EmptyState";

// Shown instead of the router's own page, which prints the raw error.
export function RouteError() {
  return (
    <Box sx={{ p: 2, maxWidth: 560, mx: "auto" }}>
      <EmptyState
        icon={<ErrorOutlineOutlinedIcon />}
        title="Die Seite konnte nicht geladen werden"
        text="Bitte lade die Seite neu. Bleibt der Fehler, versuche es später noch einmal."
        action={
          <Button variant="contained" onClick={() => window.location.reload()}>
            Neu laden
          </Button>
        }
      />
    </Box>
  );
}
