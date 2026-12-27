import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Area, Office, UserRef } from "../../api/gen";
import { deleteOfficeMutation, listOfficesOptions, listOfficesQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { UserAvatar } from "../../shared/UserAvatar";
import { useTenant } from "../auth/session";
import { OfficeDialog } from "./OfficeDialog";

export function OfficesTable({ area, editable }: { area: Area; editable: boolean }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const offices = useQuery(listOfficesOptions({ path: { tenantId, areaId: area.id } }));
  const [editing, setEditing] = useState<Office | "new" | null>(null);
  const remove = useMutation({
    ...deleteOfficeMutation(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listOfficesQueryKey({ path: { tenantId, areaId: area.id } }) }),
  });

  const confirmDelete = (office: Office) => {
    if (window.confirm(`Amt „${office.name}“ wirklich löschen?`)) {
      remove.mutate({ path: { tenantId, officeId: office.id } });
    }
  };

  return (
    <>
      <Box sx={{ px: 3 }}>
        <ErrorAlert error={offices.error ?? remove.error} />
      </Box>
      {offices.data?.length === 0 ? (
        <Typography color="textSecondary" sx={{ px: 3, pb: 1 }}>
          Noch keine Ämter.
        </Typography>
      ) : (
        <TableContainer sx={{ borderTop: 1, borderColor: "divider" }}>
          <Table size="small" sx={{ tableLayout: "fixed", "& td, & th": { px: 3 } }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: "30%" }}>Amt</TableCell>
                <TableCell>Inhaber</TableCell>
                <TableCell>Vertretung</TableCell>
                {editable && <TableCell align="right" sx={{ width: 120 }} />}
              </TableRow>
            </TableHead>
            <TableBody>
              {offices.data?.map((office) => (
                <TableRow key={office.id} hover>
                  <TableCell sx={{ fontWeight: 600, py: 1.5 }}>{office.name}</TableCell>
                  <TableCell>
                    <PersonCell person={office.holder} empty="unbesetzt" />
                  </TableCell>
                  <TableCell>
                    <PersonCell person={office.deputy} empty="–" />
                  </TableCell>
                  {editable && (
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      <Tooltip title="Bearbeiten">
                        <IconButton size="small" aria-label={`${office.name} bearbeiten`} onClick={() => setEditing(office)}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Löschen">
                        <IconButton size="small" aria-label={`${office.name} löschen`} onClick={() => confirmDelete(office)} sx={{ "&:hover": { color: "error.main" } }}>
                          <DeleteOutlineOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {editable && (
        <Box sx={{ px: 2, py: 1.5, borderTop: offices.data?.length ? 1 : 0, borderColor: "divider" }}>
          <Button size="small" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
            Amt hinzufügen
          </Button>
        </Box>
      )}
      {!editable && <Box sx={{ pb: 1 }} />}
      {editing && <OfficeDialog areaId={area.id} office={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PersonCell({ person, empty }: { person?: UserRef; empty: string }) {
  if (!person) {
    return <Typography variant="body2" color="textDisabled">{empty}</Typography>;
  }
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
      <UserAvatar name={person.displayName} size={26} />
      <Typography variant="body2">{person.displayName}</Typography>
    </Stack>
  );
}
