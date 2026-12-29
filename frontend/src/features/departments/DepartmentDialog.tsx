import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { errorMessage, hasErrorCode } from "../../api/errors";
import type { DepartmentInfo } from "../../api/gen";
import { createDepartmentMutation, updateDepartmentMutation } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useTenant } from "../auth/session";

export function DepartmentDialog({ department, onClose }: { department?: DepartmentInfo; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [name, setName] = useState(department?.name ?? "");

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
      create.mutate({ path: { tenantId }, body: { name } });
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogHeader
          icon={<BusinessCenterOutlinedIcon />}
          title={department ? `${department.name} umbenennen` : "Ressort anlegen"}
          subtitle="Ein eigenes Ressort eures Vereins"
        />
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {!nameTaken && <ErrorAlert error={mutation.error} />}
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
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={name.trim() === ""}>
            Speichern
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
