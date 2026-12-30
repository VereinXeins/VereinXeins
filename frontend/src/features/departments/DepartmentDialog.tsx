import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { errorMessage, hasErrorCode } from "../../api/errors";
import type { Department, DepartmentInfo, PermissionInfo } from "../../api/gen";
import { createDepartmentMutation, listPermissionsOptions, updateDepartmentMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useTenant } from "../auth/session";
import { PermissionChecklist } from "./PermissionChecklist";
import { suggestionHint, suggestionLabel, suggestionPermissions, type Suggestion } from "./suggestions";
import { useDepartments } from "./useDepartments";

export function DepartmentDialog({ department, onClose }: { department?: DepartmentInfo; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [name, setName] = useState(department?.name ?? "");
  const catalog = useQuery({ ...listPermissionsOptions({ path: { tenantId } }), enabled: !department });
  const [chosen, setChosen] = useState<string[]>();
  // Until the admin picks or ticks something, the dialog shows the suggestion new departments start with.
  const permissions = chosen ?? suggestionPermissions(catalog.data ?? [], "collaboration");

  // Names of departments also appear at accounts, surveys and in the own session.
  const onSuccess = async () => {
    await queryClient.invalidateQueries();
    onClose();
  };
  const create = useMutation({ ...createDepartmentMutation(), onSuccess });
  const update = useMutation({ ...updateDepartmentMutation(), onSuccess });
  const mutation = department ? update : create;
  const nameTaken = hasErrorCode(mutation.error, "conflict");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (department) {
      update.mutate({ path: { tenantId, department: department.key }, body: { version: department.version, name, active: department.active } });
    } else {
      create.mutate({ path: { tenantId }, body: { name, permissions } });
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={department ? "xs" : "sm"}>
      <form onSubmit={submit} noValidate>
        <DialogHeader
          icon={<BusinessCenterOutlinedIcon />}
          title={department ? `${department.name} umbenennen` : "Ressort anlegen"}
          subtitle="Ein eigenes Ressort eures Vereins"
        />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {!nameTaken && <ErrorAlert error={mutation.error ?? catalog.error} />}
            <TextField
              label="Name"
              autoFocus
              required
              value={name}
              error={nameTaken}
              helperText={nameTaken ? errorMessage(mutation.error) : "Zum Beispiel Festausschuss oder Kassenprüfung."}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 60 } }}
            />
            {!department && catalog.data && <StartingPermissions catalog={catalog.data} value={permissions} onChange={setChosen} />}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={name.trim() === "" || (!department && !catalog.data)}>
            Speichern
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function StartingPermissions({ catalog, value, onChange }: { catalog: PermissionInfo[]; value: string[]; onChange: (value: string[]) => void }) {
  const { id: tenantId } = useTenant();
  const standard = useDepartments(tenantId).list.filter((d) => d.standard);
  const [suggestion, setSuggestion] = useState<Suggestion>("collaboration");
  const [like, setLike] = useState<Department>("");

  // "Like a standard department" starts with the first one, so the choice never silently means no permissions.
  const pick = (next: Suggestion, department: Department = next === "standard" ? (standard[0]?.key ?? "") : "") => {
    setSuggestion(next);
    setLike(department);
    onChange(suggestionPermissions(catalog, next, department || undefined));
  };

  return (
    <>
      <TextField select label="Rechte zum Start" value={suggestion} helperText={`${suggestionHint[suggestion]} Ein Vorschlag, den ihr unten anpassen könnt.`} onChange={(e) => pick(e.target.value as Suggestion)}>
        {(Object.keys(suggestionLabel) as Suggestion[]).map((s) => (
          <MenuItem key={s} value={s}>
            {suggestionLabel[s]}
          </MenuItem>
        ))}
      </TextField>
      {suggestion === "standard" && (
        <TextField select label="Standardressort" value={like} onChange={(e) => pick("standard", e.target.value)}>
          {standard.map((d) => (
            <MenuItem key={d.key} value={d.key}>
              {d.name}
            </MenuItem>
          ))}
        </TextField>
      )}
      <PermissionChecklist catalog={catalog} value={value} onChange={onChange} />
    </>
  );
}
