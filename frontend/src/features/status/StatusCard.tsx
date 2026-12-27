import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { useHealth } from "./useHealth";

type State = "pending" | "ok" | "error";

export function StatusCard() {
  const { data, isPending, isError } = useHealth();

  let backend: State = "ok";
  let database: State = data?.database === "ok" ? "ok" : "error";
  if (isPending) {
    backend = database = "pending";
  } else if (isError) {
    backend = database = "error";
  }

  return (
    <Card sx={{ px: 2.5, py: 1.75 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 1, sm: 3 }} sx={{ alignItems: { sm: "center" } }}>
        <Typography variant="overline" component="h3" color="textSecondary">
          Systemstatus
        </Typography>
        <StatusItem label="Backend" state={backend} />
        <StatusItem label="Datenbank" state={database} />
      </Stack>
    </Card>
  );
}

const stateText: Record<State, string> = { pending: "prüfe …", ok: "erreichbar", error: "nicht erreichbar" };
const stateColor: Record<State, string> = { pending: "text.disabled", ok: "secondary.main", error: "transparent" };

function StatusItem({ label, state }: { label: string; state: State }) {
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
      <Box
        sx={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          bgcolor: stateColor[state],
          boxShadow: state === "error" ? (t) => `0 0 0 2px ${t.vars?.palette.error.main}` : "none",
        }}
      />
      <Typography variant="body2">{`${label}: ${stateText[state]}`}</Typography>
    </Stack>
  );
}
