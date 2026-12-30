import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Area, Department, User, UserWithTemporaryPassword } from "../../api/gen";
import { createUserMutation, listUsersOptions, updateUserMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useDepartments } from "../departments/useDepartments";
import { useEditBase } from "../../shared/useEditBase";
import { useMe, useTenant } from "../auth/session";
import { canControl, sharedAccountHint } from "./control";

type Props = {
  user?: User;
  initialAdmin?: boolean;
  initialDepartments?: Department[];
  areas: Area[];
  onClose: () => void;
  onCreated: (result: UserWithTemporaryPassword) => void;
};

export function UserDialog({ user, initialAdmin = false, initialDepartments = [], areas, onClose, onCreated }: Props) {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState(user?.username ?? "");
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [admin, setAdmin] = useState(user?.admin ?? initialAdmin);
  const [departments, setDepartments] = useState<Department[]>(user?.departments ?? initialDepartments);
  const [active, setActive] = useState(user?.active ?? true);
  const [areaIds, setAreaIds] = useState<number[]>(user?.areaIds ?? []);
  const known = useDepartments(tenantId);
  const inactive = (key: Department) => known.list.some((d) => d.key === key && !d.active);
  // Inactive departments cannot be given to anyone new, but stay with whoever has them.
  const offered = known.list.filter((d) => d.active || departments.includes(d.key)).map((d) => d.key);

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
  const { version, latest, onError } = useEditBase(user, async () => {
    const users = await queryClient.fetchQuery(listUsersOptions({ path: { tenantId } }));
    return users.find((u) => u.id === user?.id);
  });
  const update = useMutation({
    ...updateUserMutation(),
    onError,
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const mutation = user ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (user) {
      update.mutate({ path: { tenantId, userId: user.id }, body: { version, displayName, admin, active, departments, areaIds } });
    } else {
      create.mutate({ path: { tenantId }, body: { username, displayName, admin, departments, areaIds } });
    }
  };

  const valid = displayName.trim() !== "" && (user !== undefined || username.trim() !== "");

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<PersonOutlinedIcon />} title={user ? `${user.displayName} bearbeiten` : "Konto anlegen"} subtitle="Zugang, Admin und Ressorts" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error} />
            {latest && (
              <LatestState
                fields={{
                  Name: latest.displayName,
                  Admin: latest.admin ? "ja" : "nein",
                  Ressorts: latest.departments.map(known.nameOf).join(", "),
                  Bereiche: areas.filter((a) => latest.areaIds.includes(a.id)).map((a) => a.name).join(", "),
                  "Zugang aktiv": latest.active ? "ja" : "nein",
                }}
              />
            )}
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
            <Autocomplete
              multiple
              options={offered}
              getOptionLabel={(d) => (inactive(d) ? `${known.nameOf(d)} (inaktiv)` : known.nameOf(d))}
              value={departments}
              onChange={(_, selected) => setDepartments(selected)}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Ressorts"
                  helperText={
                    departments.some(inactive)
                      ? "Inaktive Ressorts zählen zurzeit nicht. Einmal entfernt, lassen sie sich erst nach dem Aktivieren wieder zuordnen."
                      : "Bestimmen, was die Person darf. Auch Admins dürfen außer Konten und Ressorts nur, was ihre Ressorts erlauben."
                  }
                />
              )}
            />
            <Autocomplete
              multiple
              options={areas}
              getOptionLabel={(a) => a.name}
              value={areas.filter((a) => areaIds.includes(a.id))}
              onChange={(_, selected) => setAreaIds(selected.map((a) => a.id))}
              renderInput={(params) => (
                <TextField {...params} label="Bereiche" helperText="Aufgaben und Ämter dieser Bereiche sind sichtbar." />
              )}
            />
            <div>
              <FormControlLabel control={<Switch checked={admin} onChange={(e) => setAdmin(e.target.checked)} />} label="Admin" />
              <FormHelperText>
                {user?.id === me.user.id && user.admin && !admin
                  ? "Du nimmst dir selbst den Admin-Schalter. Danach kannst du Konten, Ressorts und Rechte nicht mehr verwalten."
                  : "Admins verwalten Konten, Ressorts und Rechte. Alles andere dürfen auch sie nur über ihre Ressorts."}
              </FormHelperText>
            </div>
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
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
