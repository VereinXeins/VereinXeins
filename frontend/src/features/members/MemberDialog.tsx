import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Member, TargetGroup } from "../../api/gen";
import { createMemberMutation, listMembersOptions, listMembersQueryKey, updateMemberMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { targetGroupLabel } from "../../shared/format";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";

const allTargetGroups = Object.keys(targetGroupLabel) as TargetGroup[];

export function MemberDialog({ member, onClose }: { member?: Member; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [firstName, setFirstName] = useState(member?.firstName ?? "");
  const [lastName, setLastName] = useState(member?.lastName ?? "");
  const [targetGroups, setTargetGroups] = useState<TargetGroup[]>(member?.targetGroups ?? []);
  const [guardianName, setGuardianName] = useState(member?.guardianName ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [active, setActive] = useState(member?.active ?? true);

  const onSuccess = async () => {
    await queryClient.invalidateQueries({ queryKey: listMembersQueryKey({ path: { tenantId } }) });
    onClose();
  };
  const create = useMutation({ ...createMemberMutation(), onSuccess });
  const { version, latest, onError } = useEditBase(member, async () => {
    const members = await queryClient.fetchQuery(listMembersOptions({ path: { tenantId } }));
    return members.find((m) => m.id === member?.id);
  });
  const update = useMutation({ ...updateMemberMutation(), onError, onSuccess });
  const mutation = member ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const details = {
      firstName,
      lastName,
      targetGroups,
      guardianName: guardianName.trim() || undefined,
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
    };
    if (member) {
      update.mutate({ path: { tenantId, memberId: member.id }, body: { ...details, version, active } });
    } else {
      create.mutate({ path: { tenantId }, body: details });
    }
  };

  const youth = targetGroups.includes("active_youth");
  const valid = firstName.trim() !== "" && lastName.trim() !== "" && (!youth || guardianName.trim() !== "");
  const contactOf = guardianName.trim() ? "Gehört zum Elternteil." : undefined;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{member ? `${member.firstName} ${member.lastName} bearbeiten` : "Mitglied anlegen"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error} />
            {latest && (
              <LatestState
                fields={{
                  Vorname: latest.firstName,
                  Nachname: latest.lastName,
                  Zielgruppen: latest.targetGroups.map((g) => targetGroupLabel[g]).join(", "),
                  Elternteil: latest.guardianName,
                  "E-Mail-Adresse": latest.email,
                  Telefon: latest.phone,
                  Aktiv: latest.active ? "ja" : "nein",
                }}
              />
            )}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5}>
              <TextField label="Vorname" autoFocus required fullWidth value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              <TextField label="Nachname" required fullWidth value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </Stack>
            <Autocomplete
              multiple
              options={allTargetGroups}
              getOptionLabel={(g) => targetGroupLabel[g]}
              value={targetGroups}
              onChange={(_, selected) => setTargetGroups(selected)}
              renderInput={(params) => <TextField {...params} label="Zielgruppen" />}
            />
            <TextField
              label="Elternteil"
              required={youth}
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
              helperText="Bei Minderjährigen: Name des Elternteils, das die Nachrichten bekommt."
            />
            <TextField label="E-Mail-Adresse" type="email" value={email} onChange={(e) => setEmail(e.target.value)} helperText={contactOf} />
            <TextField label="Telefon" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} helperText={contactOf} />
            {member && <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Aktiv" />}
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
