import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Mailbox, MailPort } from "../../api/gen";
import { getMailboxOptions, updateMailboxMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";
import { mailProviders, otherProvider, providerOf } from "./mailProviders";

export function MailboxForm({ mailbox, onSaved, onCancel }: { mailbox?: Mailbox; onSaved: () => Promise<unknown>; onCancel: () => void }) {
  const tenant = useTenant();
  const path = { tenantId: tenant.id };
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState(mailbox ? (providerOf(mailbox.host, mailbox.port)?.name ?? otherProvider) : "");
  const [host, setHost] = useState(mailbox?.host ?? "");
  const [port, setPort] = useState<MailPort>(mailbox?.port ?? 587);
  const [senderAddress, setSenderAddress] = useState(mailbox?.senderAddress ?? "");
  // Follows the address until someone enters a name of its own.
  const [ownUsername, setOwnUsername] = useState(mailbox && mailbox.username !== mailbox.senderAddress ? mailbox.username : undefined);
  const [password, setPassword] = useState("");
  const [senderName, setSenderName] = useState(mailbox?.senderName ?? tenant.name);
  const username = (ownUsername ?? senderAddress).trim();

  const { version, latest, onError } = useEditBase(mailbox, async () => (await queryClient.fetchQuery(getMailboxOptions({ path }))).mailbox);
  const update = useMutation({
    ...updateMailboxMutation(),
    onSuccess: onSaved,
    onError,
  });

  const saved = latest ?? mailbox;
  const passwordKept = saved !== undefined && saved.host === host.trim().toLowerCase() && saved.port === port && saved.username === username;
  const valid = host.trim() !== "" && senderAddress.trim() !== "" && username !== "" && senderName.trim() !== "" && (passwordKept || password !== "");

  const choose = (name: string) => {
    setProvider(name);
    const preset = mailProviders.find((p) => p.name === name);
    if (preset) {
      setHost(preset.host);
      setPort(preset.port);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ path, body: { version, host: host.trim(), port, username, password: password || undefined, senderAddress: senderAddress.trim(), senderName } });
  };

  const hint = mailProviders.find((p) => p.name === provider)?.hint;

  return (
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<EmailOutlinedIcon />} title={mailbox ? "Postfach ändern" : "Postfach einrichten"} subtitle="Mails gehen von eurer eigenen Adresse aus" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {!mailbox && (
              <Typography variant="body2" color="textSecondary">
                Damit kann die App künftig Einladungen und Erinnerungen von eurer Adresse verschicken. Antworten kommen in eurem Postfach an. Du kannst das auch später einrichten.
              </Typography>
            )}
            <ErrorAlert error={update.error} />
            {latest && (
              <LatestState
                fields={{
                  Server: `${latest.host}, Port ${latest.port}`,
                  Benutzername: latest.username,
                  "E-Mail-Adresse": latest.senderAddress,
                  Absendername: latest.senderName,
                }}
              />
            )}
            <TextField select label="Anbieter" required value={provider} onChange={(e) => choose(e.target.value)}>
              {[...mailProviders.map((p) => p.name), otherProvider].map((name) => (
                <MenuItem key={name} value={name}>
                  {name}
                </MenuItem>
              ))}
            </TextField>
            {hint && <Alert severity="info">{hint}</Alert>}
            {provider === otherProvider && (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5}>
                <TextField
                  label="Server"
                  required
                  fullWidth
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  helperText="Steht in der Hilfe eures Anbieters unter „SMTP“ oder „Postausgang“."
                />
                <TextField select label="Port" value={port} onChange={(e) => setPort(Number(e.target.value) as MailPort)} sx={{ minWidth: 120 }}>
                  <MenuItem value={465}>465</MenuItem>
                  <MenuItem value={587}>587</MenuItem>
                </TextField>
              </Stack>
            )}
            <TextField label="E-Mail-Adresse" type="email" required value={senderAddress} onChange={(e) => setSenderAddress(e.target.value)} helperText="Von dieser Adresse gehen die Mails aus." />
            <TextField
              label="Benutzername"
              required
              value={ownUsername ?? senderAddress}
              onChange={(e) => setOwnUsername(e.target.value)}
              autoComplete="off"
              helperText="Meistens die E-Mail-Adresse."
            />
            <TextField
              label="Passwort"
              type="password"
              required={!passwordKept}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              helperText={passwordKept ? "Leer lassen, wenn es gleich bleibt." : "Wird verschlüsselt gespeichert und nie wieder angezeigt."}
            />
            <TextField
              label="Absendername"
              required
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              helperText="Diesen Namen sehen die Empfänger."
              slotProps={{ htmlInput: { maxLength: 100 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancel}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={update.isPending} disabled={!valid}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
  );
}
