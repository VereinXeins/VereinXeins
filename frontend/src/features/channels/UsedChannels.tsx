import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { listTenantChannelsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../auth/session";
import { canManageChannels } from "./access";
import { channelInfo, channelsPath } from "./channels";

// Only a help for distributing, so it stays silent while it is unknown what the club uses.
export function UsedChannels() {
  const tenant = useTenant();
  const channels = useQuery(listTenantChannelsOptions({ path: { tenantId: tenant.id } }));
  const used = channels.data?.filter((c) => c.used);
  if (!used) {
    return null;
  }
  if (used.length === 0) {
    return canManageChannels(tenant) ? (
      <Alert
        severity="info"
        action={
          <Button color="inherit" size="small" component={Link} to={`/vereine/${tenant.id}/${channelsPath}`} sx={{ whiteSpace: "nowrap" }}>
            Kanäle festlegen
          </Button>
        }
      >
        Für euren Verein ist noch kein Kanal eingestellt.
      </Alert>
    ) : (
      <Alert severity="info">Für euren Verein ist noch kein Kanal eingestellt. Wer in eurem Verein die Kanäle verwalten darf, kann das unter „Kanäle“ nachholen.</Alert>
    );
  }
  return (
    <div>
      <Typography variant="subtitle2">Eure Kanäle</Typography>
      <Box component="ul" aria-label="Eure Kanäle" sx={{ m: 0, pl: 2.5, typography: "body2", overflowWrap: "anywhere" }}>
        {used.map((c) => (
          <li key={c.channel}>
            {channelInfo[c.channel].name}
            {c.note && `: ${c.note}`}
          </li>
        ))}
      </Box>
    </div>
  );
}
