import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Mailbox } from "../../api/gen";
import { deleteMailboxMutation, getMailboxQueryKey, listAuditEntriesQueryKey, testMailboxMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { useMe, useTenant } from "../auth/session";
import { MailboxForm } from "./MailboxForm";

// Leads from the settings to the test mail, so nobody stops with a mailbox that was never tried.
export function MailboxDialog({ mailbox, microsoft, onClose }: { mailbox?: Mailbox; microsoft: boolean; onClose: () => void }) {
  const path = { tenantId: useTenant().id };
  const me = useMe();
  const queryClient = useQueryClient();
  const [view, setView] = useState<"overview" | "form" | "remove">(mailbox ? "overview" : "form");
  const reload = () => Promise.all([getMailboxQueryKey({ path }), listAuditEntriesQueryKey({ path })].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  const test = useMutation({ ...testMailboxMutation(), onSettled: reload });
  const remove = useMutation({
    ...deleteMailboxMutation(),
    onSuccess: async () => {
      await reload();
      onClose();
    },
  });

  const reconnect = mailbox?.kind === "microsoft" && mailbox.loginLost;

  const show = (next: typeof view) => {
    test.reset();
    remove.reset();
    setView(next);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      {view === "form" || !mailbox ? (
        <MailboxForm
          mailbox={mailbox}
          microsoft={microsoft}
          onSaved={async () => {
            await reload();
            show("overview");
          }}
          onCancel={mailbox ? () => show("overview") : onClose}
        />
      ) : view === "remove" ? (
        <>
          <DialogHeader icon={<EmailOutlinedIcon />} title="Postfach entfernen?" subtitle={mailbox.senderAddress} />
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              <ErrorAlert error={remove.error} />
              <Typography>Die App vergisst die Zugangsdaten und kann keine Mails mehr verschicken. Euer Postfach selbst bleibt, wie es ist.</Typography>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => show("overview")}>Abbrechen</Button>
            <Button variant="contained" loading={remove.isPending} onClick={() => remove.mutate({ path })}>
              Entfernen
            </Button>
          </DialogActions>
        </>
      ) : (
        <>
          <DialogHeader icon={<EmailOutlinedIcon />} title="Postfach des Vereins" subtitle="Mails gehen von eurer eigenen Adresse aus" />
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1, alignItems: "flex-start" }}>
              <ErrorAlert error={test.error} />
              <div>
                <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{mailbox.senderName}</Typography>
                <Typography variant="body2" color="textSecondary" sx={{ overflowWrap: "anywhere" }}>
                  {mailbox.senderAddress} · {mailbox.kind === "microsoft" ? "mit Microsoft verbunden" : mailbox.host}
                </Typography>
              </div>
              {mailbox.loginLost ? (
                <Alert severity="warning">
                  {reconnect
                    ? "Microsoft lässt die App nicht mehr in dieses Postfach. Verbinde es neu, damit wieder Mails verschickt werden können."
                    : "Der Mailserver nimmt die Anmeldung nicht mehr an, deshalb gehen gerade keine Mails hinaus. Prüfe das Passwort und sende dann eine Testmail."}
                </Alert>
              ) : mailbox.testedAt ? (
                <Alert severity="success">Testmail verschickt am {formatDateTime(mailbox.testedAt)}. Schau nach, ob sie bei dir angekommen ist, auch im Spam-Ordner.</Alert>
              ) : (
                <Alert severity="warning">Noch nicht getestet. Die Testmail geht an {me.user.username}.</Alert>
              )}
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                {!reconnect && (
                  <Button variant={mailbox.testedAt ? "outlined" : "contained"} loading={test.isPending} onClick={() => test.mutate({ path })}>
                    {mailbox.testedAt ? "Erneut testen" : "Testmail senden"}
                  </Button>
                )}
                <Button variant={reconnect ? "contained" : "text"} disabled={test.isPending} onClick={() => show("form")}>
                  {reconnect ? "Neu verbinden" : "Ändern"}
                </Button>
                <Button disabled={test.isPending} onClick={() => show("remove")}>
                  Entfernen
                </Button>
              </Stack>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>Schließen</Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
