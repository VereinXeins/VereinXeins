import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Area } from "../../api/gen";
import { createAreaMutation, getOverviewQueryKey, listAreasOptions, listAreasQueryKey, updateAreaMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";

export function AreaDialog({ area, suggestedName = "", onClose }: { area?: Area; suggestedName?: string; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [name, setName] = useState(area?.name ?? suggestedName);
  const [active, setActive] = useState(area?.active ?? true);

  const { version, latest, onError } = useEditBase(area, async () => {
    const areas = await queryClient.fetchQuery(listAreasOptions({ path: { tenantId } }));
    return areas.find((a) => a.id === area?.id);
  });
  const onSuccess = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listAreasQueryKey({ path: { tenantId } }) }),
      queryClient.invalidateQueries({ queryKey: getOverviewQueryKey() }),
    ]);
    onClose();
  };
  const create = useMutation({ ...createAreaMutation(), onSuccess });
  const update = useMutation({ ...updateAreaMutation(), onSuccess, onError });
  const mutation = area ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (area) {
      update.mutate({ path: { tenantId, areaId: area.id }, body: { version, name, active } });
    } else {
      create.mutate({ path: { tenantId }, body: { name } });
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<AccountTreeOutlinedIcon />} title={area ? "Bereich bearbeiten" : "Bereich anlegen"} subtitle="Eine Abteilung, Sparte oder ein Team" />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error} />
            {latest && <LatestState fields={{ Name: latest.name, Aktiv: latest.active ? "ja" : "nein" }} />}
            <TextField label="Name" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
            {area && <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Aktiv" />}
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
