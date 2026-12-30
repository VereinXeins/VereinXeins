import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Member, MemberChannel, TargetGroup } from "../../api/gen";
import { createMemberMutation, listMembersOptions, listMembersQueryKey, updateMemberMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { memberChannelLabel, targetGroupLabel } from "../../shared/format";
import { LatestState } from "../../shared/LatestState";
import { TargetGroupPicker } from "../../shared/TargetGroupPicker";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";

export function MemberDialog({ member, onClose }: { member?: Member; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [firstName, setFirstName] = useState(member?.firstName ?? "");
  const [lastName, setLastName] = useState(member?.lastName ?? "");
  const [targetGroups, setTargetGroups] = useState<TargetGroup[]>(member?.targetGroups ?? []);
  const [guardianName, setGuardianName] = useState(member?.guardianName ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [emailAllowed, setEmailAllowed] = useState(member?.emailAllowed ?? true);
  const [preferredChannel, setPreferredChannel] = useState<MemberChannel | "">(member?.preferredChannel ?? "");
  const [active, setActive] = useState(member?.active ?? true);

  const reachableByEmail = email.trim() !== "" && emailAllowed;
  const preferred = preferredChannel === "email" && !reachableByEmail ? "" : preferredChannel;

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
      emailAllowed,
      preferredChannel: preferred || undefined,
    };
    if (member) {
      update.mutate({ path: { tenantId, memberId: member.id }, body: { ...details, version, active } });
    } else {
      create.mutate({ path: { tenantId }, body: details });
    }
  };

  const youth = targetGroups.includes("active_child") || targetGroups.includes("active_youth");
  const valid = firstName.trim() !== "" && lastName.trim() !== "" && (!youth || guardianName.trim() !== "");
  const contactOf = guardianName.trim() ? "Gehört zum Elternteil." : undefined;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogHeader icon={<GroupsOutlinedIcon />} title={member ? `${member.firstName} ${member.lastName} bearbeiten` : "Mitglied anlegen"} subtitle="Mitglieder brauchen kein Konto" />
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
                  "Mails erlaubt": latest.emailAllowed ? "ja" : "nein",
                  Telefon: latest.phone,
                  "Am liebsten über": latest.preferredChannel && memberChannelLabel[latest.preferredChannel],
                  Aktiv: latest.active ? "ja" : "nein",
                }}
              />
            )}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5}>
              <TextField label="Vorname" autoFocus required fullWidth value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              <TextField label="Nachname" required fullWidth value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </Stack>
            <TargetGroupPicker label="Zielgruppen" value={targetGroups} onChange={setTargetGroups} />
            <TextField
              label="Elternteil"
              required={youth}
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
              helperText="Bei Minderjährigen: Name des Elternteils, das die Nachrichten bekommt."
            />
            <TextField label="E-Mail-Adresse" type="email" value={email} onChange={(e) => setEmail(e.target.value)} helperText={contactOf} />
            {email.trim() !== "" && (
              <FormControlLabel control={<Switch checked={emailAllowed} onChange={(e) => setEmailAllowed(e.target.checked)} />} label="Der Verein darf Mails an diese Adresse schicken" />
            )}
            <TextField label="Telefon" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} helperText={contactOf} />
            <TextField
              select
              label="Am liebsten erreichbar über"
              value={preferred}
              onChange={(e) => setPreferredChannel(e.target.value as MemberChannel | "")}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">Keine Angabe</MenuItem>
              {(Object.keys(memberChannelLabel) as MemberChannel[]).map((c) => (
                <MenuItem key={c} value={c} disabled={c === "email" && !reachableByEmail}>
                  {memberChannelLabel[c]}
                </MenuItem>
              ))}
            </TextField>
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
