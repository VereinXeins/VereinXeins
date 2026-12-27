import DomainOutlinedIcon from "@mui/icons-material/DomainOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { CreatedTenant, ManagedTenant, TenantKind } from "../../api/gen";
import { createTenantMutation, listTenantsOptions, updateTenantMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { tenantKindLabel } from "../../shared/format";
import { useEditBase } from "../../shared/useEditBase";

type Props = { tenant?: ManagedTenant; onClose: () => void; onCreated: (created: CreatedTenant) => void };

export function TenantDialog({ tenant, onClose, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(tenant?.name ?? "");
  const [kind, setKind] = useState<TenantKind>(tenant?.kind ?? "club");
  const [active, setActive] = useState(tenant?.active ?? true);
  const [adminDisplayName, setAdminDisplayName] = useState("");
  const [adminUsername, setAdminUsername] = useState("");

  // The operator may be a member, so the own session, the overview and the navigation can change too.
  const refresh = () => queryClient.invalidateQueries();
  const create = useMutation({
    ...createTenantMutation(),
    onSuccess: async (created) => {
      await refresh();
      onClose();
      onCreated(created);
    },
  });
  const { version, latest, onError } = useEditBase(tenant, async () => {
    const tenants = await queryClient.fetchQuery(listTenantsOptions());
    return tenants.find((t) => t.id === tenant?.id);
  });
  const update = useMutation({
    ...updateTenantMutation(),
    onError,
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const mutation = tenant ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (tenant) {
      update.mutate({ path: { tenantId: tenant.id }, body: { version, name, kind, active } });
    } else {
      create.mutate({ body: { name, kind, adminUsername, adminDisplayName } });
    }
  };

  const valid = name.trim() !== "" && (tenant !== undefined || (adminDisplayName.trim() !== "" && adminUsername.trim() !== ""));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<DomainOutlinedIcon />} title={tenant ? `${tenant.name} bearbeiten` : "Verein anlegen"} />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error} />
            {latest && (
              <LatestState fields={{ Name: latest.name, Art: tenantKindLabel[latest.kind], "Zugang offen": latest.active ? "ja" : "nein" }} />
            )}
            <TextField label="Name des Vereins oder Bezirks" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
            <TextField select label="Art" value={kind} onChange={(e) => setKind(e.target.value as TenantKind)}>
              {Object.entries(tenantKindLabel).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            {tenant ? (
              <div>
                <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Zugang offen" />
                {tenant.active && !active && (
                  <FormHelperText>Niemand kann den Verein mehr öffnen, auch seine Admins nicht. Die Daten bleiben erhalten.</FormHelperText>
                )}
              </div>
            ) : (
              <>
                <TextField
                  label="Name der Person, die den Verein verwaltet"
                  required
                  value={adminDisplayName}
                  onChange={(e) => setAdminDisplayName(e.target.value)}
                />
                <TextField
                  label="E-Mail-Adresse dieser Person"
                  type="email"
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  helperText="Sie wird Admin. Gibt es dazu schon ein Konto, bleiben dessen Name und Passwort."
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={!valid}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
