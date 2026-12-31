import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Area, Office } from "../../api/gen";
import {
  createOfficeMutation,
  listOfficesOptions,
  listOfficesQueryKey,
  listOfficeHoldersOptions,
  listTaskAssigneesOptions,
  updateOfficeMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { can } from "../../shared/permissions";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";

const NONE = "";

export function OfficeDialog({ area, office, onClose }: { area: Area; office?: Office; onClose: () => void }) {
  const areaId = area.id;
  const tenant = useTenant();
  const tenantId = tenant.id;
  const queryClient = useQueryClient();
  const users = useQuery(listOfficeHoldersOptions({ path: { tenantId } }));
  const [name, setName] = useState(office?.name ?? "");
  const [holderId, setHolderId] = useState(office?.holder?.id.toString() ?? NONE);
  const [deputyId, setDeputyId] = useState(office?.deputy?.id.toString() ?? NONE);

  const { version, latest, onError } = useEditBase(office, async () => {
    const offices = await queryClient.fetchQuery(listOfficesOptions({ path: { tenantId, areaId } }));
    return offices.find((o) => o.id === office?.id);
  });
  const onSuccess = async () => {
    await queryClient.invalidateQueries({ queryKey: listOfficesQueryKey({ path: { tenantId, areaId } }) });
    onClose();
  };
  const create = useMutation({ ...createOfficeMutation(), onSuccess });
  const update = useMutation({ ...updateOfficeMutation(), onSuccess, onError });
  const mutation = office ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = {
      name,
      holderId: holderId === NONE ? undefined : Number(holderId),
      deputyId: deputyId === NONE ? undefined : Number(deputyId),
    };
    if (office) {
      update.mutate({ path: { tenantId, officeId: office.id }, body: { ...body, version } });
    } else {
      create.mutate({ path: { tenantId, areaId }, body });
    }
  };

  const holders = users.data ?? [];
  // An office gives no access. Its tasks would leave the previous holder and reach nobody, without anyone noticing.
  const hasTasks = tenant.appFunctions.includes("tasks") && area.active;
  const readers = useQuery({
    ...listTaskAssigneesOptions({ path: { tenantId }, query: { areaId } }),
    enabled: hasTasks && can(tenant, "tasks.read", "tasks.create", "tasks.manage"),
  });
  const chosen = hasTasks ? holders.filter((u) => [holderId, deputyId].includes(u.id.toString())) : [];
  const withoutAccess = chosen.filter((u) => readers.data?.some((r) => r.id === u.id) === false);
  const personSelect = (label: string, value: string, onChange: (v: string) => void) => (
    <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <MenuItem value={NONE}>
        <em>niemand</em>
      </MenuItem>
      {holders.map((u) => (
        <MenuItem key={u.id} value={u.id.toString()}>
          {u.displayName}
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<BadgeOutlinedIcon />} title={office ? "Amt bearbeiten" : "Amt hinzufügen"} subtitle="Wer ist zuständig, wer vertritt?" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error ?? users.error} />
            {latest && <LatestState fields={{ Bezeichnung: latest.name, Inhaber: latest.holder?.displayName, Vertretung: latest.deputy?.displayName }} />}
            <TextField label="Bezeichnung" placeholder="z. B. Kassenwart" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
            {personSelect("Inhaber", holderId, setHolderId)}
            {personSelect("Vertretung", deputyId, setDeputyId)}
            {chosen.length > 0 && !readers.data && !readers.isLoading && (
              <Alert severity="info">Ob der Zugang zu den Aufgaben des Bereichs reicht, lässt sich hier nicht prüfen. Ohne ihn kommen Aufgaben des Amts nicht an.</Alert>
            )}
            {withoutAccess.length > 0 && (
              <Alert severity="warning">
                Ohne Zugang zu den Aufgaben des Bereichs: {withoutAccess.map((u) => u.displayName).join(", ")}. Aufgaben des Amts kommen dort nicht an. Admins können den Zugang unter „Konten“ geben.
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={!name.trim()}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
