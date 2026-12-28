import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { TenantChannel } from "../../api/gen";
import { listTenantChannelsOptions, updateTenantChannelMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { IconBadge } from "../../shared/IconBadge";
import { useTenant } from "../auth/session";
import { ChannelNoteDialog } from "./ChannelNoteDialog";
import { channelInfo } from "./channels";
import { useReloadChannels } from "./useReloadChannels";

export function ChannelList() {
  const { id: tenantId } = useTenant();
  const channels = useQuery(listTenantChannelsOptions({ path: { tenantId } }));
  const reload = useReloadChannels();
  const update = useMutation({ ...updateTenantChannelMutation(), onSuccess: reload, onError: reload });
  const [editing, setEditing] = useState<TenantChannel | null>(null);

  return (
    <>
      <ErrorAlert error={channels.error ?? update.error} />
      {channels.isPending && <CircularProgress />}
      <Box component="ul" aria-label="Kanäle" sx={{ listStyle: "none", p: 0, m: 0, "& > li + li": { borderTop: 1, borderColor: "divider" } }}>
        {channels.data?.map((c) => {
          const { name, example, icon } = channelInfo[c.channel];
          return (
            <Stack key={c.channel} component="li" direction="row" spacing={2} sx={{ alignItems: "center", px: { xs: 1.5, sm: 2.5 }, py: 1.5 }}>
              <IconBadge solid={c.used}>{icon}</IconBadge>
              <Box sx={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography sx={{ fontWeight: 600 }}>{name}</Typography>
                <Typography variant="body2" color="textSecondary">
                  {c.note || example}
                </Typography>
                <Button size="small" aria-label={`Hinweis zu ${name} ändern`} onClick={() => setEditing(c)} sx={{ ml: -0.75 }}>
                  {c.note ? "Hinweis ändern" : "Hinweis ergänzen"}
                </Button>
              </Box>
              <Switch
                edge="end"
                checked={c.used}
                disabled={update.isPending}
                onChange={(e) => update.mutate({ path: { tenantId, channel: c.channel }, body: { version: c.version, used: e.target.checked, note: c.note } })}
                slotProps={{ input: { "aria-label": `${name} nutzen` } }}
              />
            </Stack>
          );
        })}
      </Box>
      {editing && <ChannelNoteDialog channel={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
