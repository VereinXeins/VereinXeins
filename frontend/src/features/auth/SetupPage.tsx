import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { completeSetupMutation, getSetupStatusOptions, getSetupStatusQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { AuthCard } from "./AuthCard";
import { passwordsValid } from "./password";
import { PasswordFields } from "./PasswordFields";
import { meQueryKey } from "./session";

export function SetupPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const codeRequired = useQuery(getSetupStatusOptions()).data?.codeRequired ?? false;

  const setup = useMutation({
    ...completeSetupMutation(),
    onSuccess: async (me) => {
      queryClient.setQueryData(meQueryKey, me);
      queryClient.setQueryData(getSetupStatusQueryKey(), { required: false, codeRequired: false });
      await navigate({ to: "/" });
    },
  });

  const valid = displayName.trim() !== "" && /^[A-Za-z0-9._-]{3,64}$/.test(username) && passwordsValid(password, repeat) && (!codeRequired || setupCode.trim() !== "");

  return (
    <AuthCard
      title="Ersteinrichtung"
      intro="Lege das erste Admin-Konto an. Weitere Konten, Bereiche und Ämter richtest du danach in der App ein."
      onSubmit={() => setup.mutate({ body: { displayName, username, password, setupCode: codeRequired ? setupCode.trim() : undefined } })}
    >
      <ErrorAlert error={setup.error} />
      {codeRequired && (
        <TextField
          label="Einrichtungscode"
          autoComplete="off"
          autoFocus
          required
          value={setupCode}
          onChange={(e) => setSetupCode(e.target.value)}
          helperText="Steht auf dem Server, siehe Deployment-Doku"
        />
      )}
      <TextField label="Dein Name" autoFocus={!codeRequired} required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      <TextField
        label="Anmeldename"
        autoComplete="username"
        required
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        helperText="3–64 Zeichen: Buchstaben, Ziffern, Punkt, Binde- oder Unterstrich"
      />
      <PasswordFields password={password} repeat={repeat} onPassword={setPassword} onRepeat={setRepeat} />
      <Button type="submit" variant="contained" size="large" loading={setup.isPending} disabled={!valid}>
        Admin-Konto anlegen
      </Button>
    </AuthCard>
  );
}
