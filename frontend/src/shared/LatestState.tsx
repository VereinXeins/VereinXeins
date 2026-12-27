import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";

export function LatestState({ fields }: { fields: Record<string, string | undefined> }) {
  return (
    <Alert severity="info">
      Jetzt gespeichert:
      <Box component="ul" sx={{ my: 0.5, pl: 2.5 }}>
        {Object.entries(fields).map(([label, value]) => (
          <li key={label}>
            {label}: {value || "–"}
          </li>
        ))}
      </Box>
      „Trotzdem speichern“ ersetzt das durch deine Eingaben.
    </Alert>
  );
}
