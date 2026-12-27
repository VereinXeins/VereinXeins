import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { changeDisplayNameMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { meQueryKey, meQueryOptions, useMe } from "../auth/session";

export function NameForm() {
  const [saves, setSaves] = useState(0);
  // A new key starts the next edit from the state that was just saved.
  return <NameEdit key={saves} justSaved={saves > 0} onSaved={() => setSaves((n) => n + 1)} />;
}

function NameEdit({ justSaved, onSaved }: { justSaved: boolean; onSaved: () => void }) {
  const { user } = useMe();
  // The edit stays based on what was shown when it began, even if the account is loaded again meanwhile.
  const [base] = useState(user);
  const [name, setName] = useState(user.displayName);
  const queryClient = useQueryClient();
  const { version, latest, onError } = useEditBase(base, async () => (await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 }))?.user);

  const save = useMutation({
    ...changeDisplayNameMutation(),
    onSuccess: async (_, { body }) => {
      // Shows the saved name even if loading the account again fails.
      queryClient.setQueryData(meQueryOptions.queryKey, (me) => me && { ...me, user: { ...me.user, displayName: body.displayName } });
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      onSaved();
    },
    onError,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ body: { version, displayName: name.trim() } });
  };

  const unchanged = name.trim() === (latest ?? base).displayName;

  return (
    <Stack component="form" spacing={2.5} onSubmit={submit} noValidate>
      {justSaved && unchanged && <Alert severity="success">Dein Name wurde gespeichert.</Alert>}
      <ErrorAlert error={save.error} />
      {latest && <LatestState fields={{ Name: latest.displayName }} />}
      <TextField
        label="Vor- und Nachname"
        autoComplete="name"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        helperText="So sehen dich die anderen in deinen Vereinen."
        slotProps={{ htmlInput: { maxLength: 120 } }}
      />
      <Button type="submit" variant="contained" size="large" loading={save.isPending} disabled={!name.trim() || unchanged}>
        {latest ? "Trotzdem speichern" : "Name speichern"}
      </Button>
    </Stack>
  );
}
