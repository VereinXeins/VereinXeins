import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { changePasswordMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { passwordsValid } from "./password";
import { PasswordFields } from "./PasswordFields";
import { meQueryKey, useMe } from "./session";

type Props = {
  // Gold is reserved for the main action of a page.
  mainAction?: boolean;
  onChanged?: () => Promise<void>;
};

export function ChangePasswordForm({ mainAction = false, onChanged }: Props) {
  const forced = useMe().user.mustChangePassword;
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [done, setDone] = useState(false);

  const change = useMutation({
    ...changePasswordMutation(),
    onSuccess: async () => {
      setCurrent("");
      setNext("");
      setRepeat("");
      setDone(true);
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      await onChanged?.();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setDone(false);
    change.mutate({ body: { currentPassword: current, newPassword: next } });
  };

  return (
    <Stack component="form" spacing={2.5} onSubmit={submit} noValidate>
      {forced && <Alert severity="info">Du hast ein vorläufiges Passwort bekommen. Bitte lege jetzt ein eigenes fest.</Alert>}
      {done && <Alert severity="success">Dein Passwort wurde geändert.</Alert>}
      <ErrorAlert error={change.error} />
      <TextField
        label={forced ? "Vorläufiges Passwort" : "Bisheriges Passwort"}
        type="password"
        autoComplete="current-password"
        required
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <PasswordFields password={next} repeat={repeat} onPassword={setNext} onRepeat={setRepeat} label="Neues Passwort" />
      <Button
        type="submit"
        variant={mainAction ? "contained" : "outlined"}
        size="large"
        loading={change.isPending}
        disabled={!current || !passwordsValid(next, repeat)}
      >
        Passwort ändern
      </Button>
    </Stack>
  );
}
