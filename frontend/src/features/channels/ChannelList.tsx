import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import type { TenantChannel } from "../../api/gen";
import { getMailboxOptions, listTenantChannelsOptions, updateTenantChannelMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { IconBadge } from "../../shared/IconBadge";
import { useTenant } from "../auth/session";
import { canManageChannels, canManageMailbox } from "./access";
import { ChannelNoteDialog } from "./ChannelNoteDialog";
import { channelInfo } from "./channels";
import { MailboxDialog } from "./MailboxDialog";
import { useReloadChannels } from "./useReloadChannels";

export function ChannelList() {
  const tenant = useTenant();
  const tenantId = tenant.id;
  const managesChannels = canManageChannels(tenant);
  const channels = useQuery(listTenantChannelsOptions({ path: { tenantId } }));
  const reload = useReloadChannels();
  const update = useMutation({ ...updateTenantChannelMutation(), onSuccess: reload, onError: reload });
  const mail = useQuery({ ...getMailboxOptions({ path: { tenantId } }), enabled: canManageMailbox(tenant) });
  const mailbox = mail.data?.mailbox;
  const cameBack = useLocation({ select: (l) => l.state.showMailbox ?? false });
  const [mailboxOpen, setMailboxOpen] = useState(cameBack);
  const navigate = useNavigate();
  const [editing, setEditing] = useState<TenantChannel | null>(null);

  const change = (c: TenantChannel, used: boolean) =>
    update.mutate(
      { path: { tenantId, channel: c.channel }, body: { version: c.version, used, note: c.note } },
      {
        onSuccess: () => {
          if (c.channel === "email" && used && mail.data?.available && !mailbox) {
            setMailboxOpen(true);
          }
        },
      },
    );

  const closeMailbox = () => {
    setMailboxOpen(false);
    if (cameBack) {
      // Otherwise it would open again whenever the page is reloaded.
      void navigate({ to: ".", search: true, replace: true });
    }
  };

  return (
    <>
      <ErrorAlert error={channels.error ?? mail.error ?? update.error} />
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
                {c.channel === "email" && mail.data && (c.used || mailbox) && (
                  <Typography variant="body2" color="textSecondary">
                    {mailbox
                      ? `Postfach: ${mailbox.senderAddress}${mailbox.loginLost ? mailbox.kind === "microsoft" ? " (muss neu verbunden werden)" : " (Anmeldung abgelehnt)" : mailbox.testedAt ? "" : " (noch nicht getestet)"}`
                      : mail.data.available
                        ? "Postfach: noch nicht eingerichtet"
                        : "Ein Postfach lässt sich auf diesem Server noch nicht einrichten."}
                  </Typography>
                )}
                <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: 0.5, ml: -0.75 }}>
                  {managesChannels && (
                    <Button size="small" aria-label={`Hinweis zu ${name} ändern`} onClick={() => setEditing(c)}>
                      {c.note ? "Hinweis ändern" : "Hinweis ergänzen"}
                    </Button>
                  )}
                  {c.channel === "email" && mail.data?.available && (c.used || mailbox) && (
                    <Button size="small" onClick={() => setMailboxOpen(true)}>
                      {mailbox ? "Postfach bearbeiten" : "Postfach einrichten"}
                    </Button>
                  )}
                </Stack>
              </Box>
              {managesChannels && (
                <Switch
                  edge="end"
                  checked={c.used}
                  disabled={update.isPending}
                  onChange={(e) => change(c, e.target.checked)}
                  slotProps={{ input: { "aria-label": `${name} nutzen` } }}
                />
              )}
            </Stack>
          );
        })}
      </Box>
      {mailboxOpen && mail.data?.available && <MailboxDialog mailbox={mailbox} microsoft={mail.data.microsoft} onClose={closeMailbox} />}
      {editing && <ChannelNoteDialog channel={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
