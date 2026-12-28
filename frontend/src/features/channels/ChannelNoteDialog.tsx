import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { TenantChannel } from "../../api/gen";
import { listTenantChannelsOptions, updateTenantChannelMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";
import { channelInfo } from "./channels";
import { useReloadChannels } from "./useReloadChannels";

export function ChannelNoteDialog({ channel, onClose }: { channel: TenantChannel; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const reload = useReloadChannels();
  const [note, setNote] = useState(channel.note);
  const { version, latest, onError } = useEditBase(channel, async () => {
    const list = await queryClient.fetchQuery(listTenantChannelsOptions({ path: { tenantId } }));
    return list.find((c) => c.channel === channel.channel);
  });
  const update = useMutation({
    ...updateTenantChannelMutation(),
    onSuccess: async () => {
      await reload();
      onClose();
    },
    onError,
  });
  const { name, icon } = channelInfo[channel.channel];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ path: { tenantId, channel: channel.channel }, body: { version, used: (latest ?? channel).used, note } });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={icon} title={name} subtitle="Was ist damit bei euch gemeint?" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={update.error} />
            {latest && <LatestState fields={{ Hinweis: latest.note }} />}
            <TextField
              label="Hinweis"
              autoFocus
              multiline
              minRows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              helperText="Zum Beispiel, welche Gruppe gemeint ist. Alle mit einem Konto im Verein können ihn lesen. Bitte keine Einladungslinks und Passwörter."
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={update.isPending}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
