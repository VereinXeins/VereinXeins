import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { connectMicrosoftMailboxMutation, getMailboxQueryKey, listAuditEntriesQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { PageHeader } from "../../shared/PageHeader";
import { channelsPath } from "./channels";
import { returnPath } from "./microsoftLogin";

// Microsoft sends the browser here after the login, either with a code or with an error.
export function MicrosoftReturnPage() {
  const answer = new URLSearchParams(useLocation({ select: (l) => l.searchStr }));
  const code = answer.get("code");
  const state = answer.get("state");
  const tenantId = state?.split(".")[0];
  const queryClient = useQueryClient();
  const router = useRouter();
  const started = useRef(false);

  const back = () => {
    const home = tenantId ? `/vereine/${tenantId}/` : "/";
    const from = returnPath();
    const href = from?.startsWith(home) ? from : tenantId ? `${home}${channelsPath}` : home;
    router.history.replace(href, { showMailbox: true });
  };
  const connect = useMutation({
    ...connectMicrosoftMailboxMutation(),
    onSuccess: async (_, { path }) => {
      await Promise.all([getMailboxQueryKey({ path }), listAuditEntriesQueryKey({ path })].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      back();
    },
  });

  useEffect(() => {
    // A code works only once, and development mode runs effects twice.
    if (code && state && tenantId && !started.current) {
      started.current = true;
      connect.mutate({ path: { tenantId }, body: { code, state } });
    }
  }, [code, state, tenantId, connect]);

  const failed = !code || connect.isError;
  return (
    <>
      <PageHeader icon={<EmailOutlinedIcon />} title="Postfach verbinden" description="Mails gehen von eurer eigenen Adresse aus." />
      <Card sx={{ p: { xs: 2.5, sm: 4 } }}>
        {failed ? (
          <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
            <ErrorAlert error={connect.error} />
            {!code && (
              <Typography>
                Das Postfach wurde nicht verbunden, weil die Anmeldung abgebrochen oder abgelehnt wurde. Wenn Microsoft nach der Genehmigung eines Admins gefragt hat, muss zuerst zustimmen, wer bei euch
                Microsoft 365 verwaltet.
              </Typography>
            )}
            <Button variant="contained" onClick={back}>
              Zurück zum Postfach
            </Button>
          </Stack>
        ) : (
          <Stack direction="row" spacing={2} role="status" sx={{ alignItems: "center" }}>
            <CircularProgress size={24} />
            <Typography>Das Postfach wird verbunden …</Typography>
          </Stack>
        )}
      </Card>
    </>
  );
}
