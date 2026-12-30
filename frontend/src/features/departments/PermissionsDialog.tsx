import BusinessCenterOutlinedIcon from "@mui/icons-material/BusinessCenterOutlined";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import { useQuery } from "@tanstack/react-query";

import type { DepartmentInfo } from "../../api/gen";
import { getDepartmentOptions, listPermissionsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useTenant } from "../auth/session";
import { PermissionsEditor } from "./PermissionsEditor";

export function PermissionsDialog({ department, onClose }: { department: DepartmentInfo; onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const detail = useQuery(getDepartmentOptions({ path: { tenantId, department: department.key } }));
  const catalog = useQuery(listPermissionsOptions({ path: { tenantId } }));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogHeader icon={<BusinessCenterOutlinedIcon />} title={`Rechte von ${department.name}`} subtitle={department.standard ? "Standardressort" : "Eigenes Ressort eures Vereins"} />
      <DialogContent>
        <ErrorAlert error={detail.error ?? catalog.error} />
        {(detail.isPending || catalog.isPending) && <CircularProgress />}
        {detail.data && catalog.data && <PermissionsEditor detail={detail.data} catalog={catalog.data} onClose={onClose} />}
      </DialogContent>
      {!(detail.data && catalog.data) && (
        <DialogActions>
          <Button onClick={onClose}>Schließen</Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
