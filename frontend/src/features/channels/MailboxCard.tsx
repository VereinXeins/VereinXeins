import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { deleteMailboxMutation, getMailboxOptions, getMailboxQueryKey, listAuditEntriesQueryKey, testMailboxMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Panel } from "../../shared/Panel";
import { useMe, useTenant } from "../auth/session";
import { MailboxDialog } from "./MailboxDialog";

export function MailboxCard() {
  const path = { tenantId: useTenant().id };
  const me = useMe();
  const queryClient = useQueryClient();
  const state = useQuery(getMailboxOptions({ path }));
  const [open, setOpen] = useState<"edit" | "remove" | null>(null);
  const reload = () => Promise.all([getMailboxQueryKey({ path }), listAuditEntriesQueryKey({ path })].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  const test = useMutation({ ...testMailboxMutation(), onSettled: reload });
  const remove = useMutation({
    ...deleteMailboxMutation(),
    onSuccess: async () => {
      await reload();
      setOpen(null);
    },
  });
  const mailbox = state.data?.mailbox;

  const edit = () => {
    test.reset();
    setOpen("edit");
  };

  return (
    <Panel title="Postfach des Vereins">
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <ErrorAlert error={state.error ?? test.error} />
        {state.isPending && <CircularProgress />}
        {state.data && !mailbox && (
          <>
            <Typography color="textSecondary">
              Trage das E-Mail-Postfach eures Vereins ein. Damit kann die App künftig Einladungen und Erinnerungen von eurer eigenen Adresse verschicken. Antworten kommen in
              eurem Postfach an.
            </Typography>
            {state.data.available ? (
              <Button variant="contained" onClick={edit}>
                Postfach einrichten
              </Button>
            ) : (
              <Alert severity="info">Auf diesem Server lassen sich noch keine Postfächer einrichten. Bitte melde dich beim Betreiber der App.</Alert>
            )}
          </>
        )}
        {mailbox && (
          <>
            <div>
              <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{mailbox.senderName}</Typography>
              <Typography variant="body2" color="textSecondary" sx={{ overflowWrap: "anywhere" }}>
                {mailbox.senderAddress} · {mailbox.host}
              </Typography>
            </div>
            {mailbox.testedAt ? (
              <Alert severity="success">
                Testmail verschickt am {formatDateTime(mailbox.testedAt)}. Schau nach, ob sie bei dir angekommen ist, auch im Spam-Ordner.
              </Alert>
            ) : (
              <Alert severity="warning">Noch nicht getestet. Die Testmail geht an {me.user.username}.</Alert>
            )}
            <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
              <Button variant={mailbox.testedAt ? "outlined" : "contained"} loading={test.isPending} onClick={() => test.mutate({ path })}>
                {mailbox.testedAt ? "Erneut testen" : "Testmail senden"}
              </Button>
              <Button disabled={test.isPending} onClick={edit}>
                Ändern
              </Button>
              <Button
                disabled={test.isPending}
                onClick={() => {
                  test.reset();
                  setOpen("remove");
                }}
              >
                Entfernen
              </Button>
            </Stack>
          </>
        )}
      </Stack>
      {open === "edit" && <MailboxDialog mailbox={mailbox} onSaved={reload} onClose={() => setOpen(null)} />}
      {open === "remove" && (
        <Dialog open onClose={() => setOpen(null)} maxWidth="xs">
          <DialogTitle>Postfach entfernen?</DialogTitle>
          <DialogContent>
            <Stack spacing={2}>
              <ErrorAlert error={remove.error} />
              <Typography>Die App vergisst die Zugangsdaten und kann keine Mails mehr verschicken. Euer Postfach selbst bleibt, wie es ist.</Typography>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpen(null)}>Abbrechen</Button>
            <Button variant="contained" loading={remove.isPending} onClick={() => remove.mutate({ path })}>
              Entfernen
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Panel>
  );
}
