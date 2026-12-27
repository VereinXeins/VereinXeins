import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import type { TenantKind } from "../../api/gen";
import { completeSetupMutation, getSetupStatusOptions, getSetupStatusQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { isEmail, tenantKindLabel } from "../../shared/format";
import { AuthCard } from "./AuthCard";
import { passwordsValid } from "./password";
import { PasswordFields } from "./PasswordFields";
import { meQueryKey } from "./session";

export function SetupPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [tenantName, setTenantName] = useState("");
  const [tenantKind, setTenantKind] = useState<TenantKind>("club");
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

  const valid = displayName.trim() !== "" && isEmail(username) && tenantName.trim() !== "" && passwordsValid(password, repeat) && (!codeRequired || setupCode.trim() !== "");

  return (
    <AuthCard
      title="Ersteinrichtung"
      intro="Lege den ersten Verein und sein Admin-Konto an. Weitere Konten, Bereiche und Ämter richtest du danach in der App ein."
      onSubmit={() => setup.mutate({ body: { tenantName, tenantKind, displayName, username, password, setupCode: codeRequired ? setupCode.trim() : undefined } })}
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
      <TextField label="Name des Vereins oder Bezirks" autoFocus={!codeRequired} required value={tenantName} onChange={(e) => setTenantName(e.target.value)} />
      <TextField select label="Art" value={tenantKind} onChange={(e) => setTenantKind(e.target.value as TenantKind)}>
        {Object.entries(tenantKindLabel).map(([value, label]) => (
          <MenuItem key={value} value={value}>
            {label}
          </MenuItem>
        ))}
      </TextField>
      <TextField label="Dein Name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      <TextField
        label="E-Mail-Adresse"
        type="email"
        autoComplete="username"
        required
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        helperText="Damit meldest du dich an."
      />
      <PasswordFields password={password} repeat={repeat} onPassword={setPassword} onRepeat={setRepeat} />
      <Button type="submit" variant="contained" size="large" loading={setup.isPending} disabled={!valid}>
        Admin-Konto anlegen
      </Button>
    </AuthCard>
  );
}
