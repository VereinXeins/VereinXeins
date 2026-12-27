import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Area, Role, User, UserWithTemporaryPassword } from "../../api/gen";
import { createUserMutation, updateUserMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { isEmail, roleLabel } from "../../shared/format";
import { useMe, useTenant } from "../auth/session";
import { canControl, sharedAccountHint } from "./control";

type Props = {
  user?: User;
  areas: Area[];
  onClose: () => void;
  onCreated: (result: UserWithTemporaryPassword) => void;
};

export function UserDialog({ user, areas, onClose, onCreated }: Props) {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState(user?.username ?? "");
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "contributor");
  const [active, setActive] = useState(user?.active ?? true);
  const [areaIds, setAreaIds] = useState<number[]>(user?.areaIds ?? []);

  // Names and assignments of accounts also appear in offices, the audit log and the own session.
  const refresh = () => queryClient.invalidateQueries();
  const create = useMutation({
    ...createUserMutation(),
    onSuccess: async (result) => {
      await refresh();
      onClose();
      onCreated(result);
    },
  });
  const update = useMutation({
    ...updateUserMutation(),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const mutation = user ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (user) {
      update.mutate({ path: { tenantId, userId: user.id }, body: { displayName, role, active, areaIds } });
    } else {
      create.mutate({ path: { tenantId }, body: { username, displayName, role, areaIds } });
    }
  };

  const valid = displayName.trim() !== "" && (user !== undefined || isEmail(username));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{user ? `${user.displayName} bearbeiten` : "Konto anlegen"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error} />
            <TextField
              label="Name"
              autoFocus
              required
              value={displayName}
              disabled={user && !canControl(me.user, user)}
              helperText={user && !canControl(me.user, user) ? sharedAccountHint : undefined}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            <TextField
              label={user ? "Anmeldename" : "E-Mail-Adresse"}
              type={user ? "text" : "email"}
              required
              value={username}
              disabled={user !== undefined}
              onChange={(e) => setUsername(e.target.value)}
              helperText={user ? "Der Anmeldename lässt sich nicht ändern." : "Damit meldet sich die Person an. Gibt es dazu schon ein Konto, wird es in diesen Verein aufgenommen."}
            />
            <TextField select label="Rolle" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {Object.entries(roleLabel).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <Autocomplete
              multiple
              options={areas}
              getOptionLabel={(a) => a.name}
              value={areas.filter((a) => areaIds.includes(a.id))}
              onChange={(_, selected) => setAreaIds(selected.map((a) => a.id))}
              disabled={role === "admin"}
              renderInput={(params) => (
                <TextField {...params} label="Bereiche" helperText={role === "admin" ? "Admins sehen alle Bereiche." : "Nur diese Bereiche sind sichtbar."} />
              )}
            />
            {user && (
              <div>
                <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Zugang aktiv" />
                {user.active && !active && (
                  <FormHelperText>Die Person verliert den Zugang zu diesem Verein und ihre Ämter darin. Beim Reaktivieren kommen die Ämter nicht zurück.</FormHelperText>
                )}
              </div>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={!valid}>
            Speichern
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
