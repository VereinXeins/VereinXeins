import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { ChannelList } from "../channels/ChannelList";

export function ChannelsStep() {
  return (
    <Stack spacing={2}>
      <div>
        <Typography variant="h6" component="h3">
          Worüber erreicht ihr eure Leute?
        </Typography>
        <Typography color="textSecondary">Schalte ein, was ihr nutzt. Ein Kanal genügt für den Anfang. Bei E-Mail kannst du gleich euer Postfach eintragen oder das später nachholen.</Typography>
      </div>
      <Box sx={{ border: 1, borderColor: "divider", borderRadius: "12px" }}>
        <ChannelList />
      </Box>
    </Stack>
  );
}
