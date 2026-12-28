import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockResetIcon from "@mui/icons-material/LockReset";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { User, UserWithTemporaryPassword } from "../../api/gen";
import { listAreasOptions, listUsersOptions, listUsersQueryKey, resetUserPasswordMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { departmentLabel, formatDateTime, roleLabel } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { TablePager } from "../../shared/TablePager";
import { usePages } from "../../shared/usePages";
import { UserAvatar } from "../../shared/UserAvatar";
import { useMe, useTenant } from "../auth/session";
import { canControl, sharedAccountHint } from "./control";
import { TemporaryPasswordDialog } from "./TemporaryPasswordDialog";
import { UserDialog } from "./UserDialog";

export function UsersPage() {
  const me = useMe();
  const { id: tenantId, name: tenantName } = useTenant();
  const queryClient = useQueryClient();
  const users = useQuery(listUsersOptions({ path: { tenantId } }));
  const areas = useQuery(listAreasOptions({ path: { tenantId } }));
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const pages = usePages(users.data);
  const [issued, setIssued] = useState<UserWithTemporaryPassword | null>(null);

  const reset = useMutation({
    ...resetUserPasswordMutation(),
    onSuccess: async (result) => {
      setIssued(result);
      await queryClient.invalidateQueries({ queryKey: listUsersQueryKey({ path: { tenantId } }) });
    },
  });

  const areaName = (id: number) => areas.data?.find((a) => a.id === id)?.name ?? `#${id}`;
  const confirmReset = (user: User) => {
    if (window.confirm(`Passwort von ${user.displayName} zurücksetzen? Alle Anmeldungen dieses Kontos werden beendet.`)) {
      reset.mutate({ path: { tenantId, userId: user.id } });
    }
  };

  return (
    <>
      <PageHeader
        icon={<PeopleOutlinedIcon />}
        title="Konten"
        description={`Wer auf ${tenantName} zugreifen darf. Admins sehen alle Bereiche, Zuarbeitende nur die zugeordneten.`}
        action={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
            Konto anlegen
          </Button>
        }
      />
      <Stack spacing={2}>
        <ErrorAlert error={users.error ?? reset.error} />
        {users.isPending && <CircularProgress />}
        {users.data && (
          <Card>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Person</TableCell>
                    <TableCell>Rolle</TableCell>
                    <TableCell>Ressorts</TableCell>
                    <TableCell>Bereiche</TableCell>
                    <TableCell>Letzte Anmeldung</TableCell>
                    <TableCell align="right" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pages.rows.map((user) => (
                    <TableRow key={user.id} hover sx={{ opacity: user.active ? 1 : 0.85 }}>
                      <TableCell sx={{ py: 1.5 }}>
                        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                          <UserAvatar name={user.displayName} size={36} />
                          <Box sx={{ minWidth: 0 }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                {user.displayName}
                              </Typography>
                              {!user.active && <Chip size="small" variant="outlined" label="deaktiviert" />}
                              {user.active && user.mustChangePassword && <Chip size="small" color="info" variant="outlined" label="vorläufiges Passwort" />}
                            </Stack>
                            <Typography variant="caption" color="textSecondary">
                              {user.username}
                            </Typography>
                          </Box>
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={user.role === "admin" ? "primary" : "default"}
                          label={roleLabel[user.role]}
                        />
                      </TableCell>
                      <TableCell>
                        {user.departments.length === 0 ? (
                          <Typography variant="body2" color="textDisabled">
                            –
                          </Typography>
                        ) : (
                          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
                            {user.departments.map((d) => (
                              <Chip key={d} size="small" variant="outlined" color="secondary" label={departmentLabel[d]} />
                            ))}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell>
                        {user.role === "admin" ? (
                          <Typography variant="body2" color="textSecondary">
                            alle
                          </Typography>
                        ) : user.areaIds.length === 0 ? (
                          <Typography variant="body2" color="textDisabled">
                            –
                          </Typography>
                        ) : (
                          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
                            {user.areaIds.map((id) => (
                              <Chip key={id} size="small" variant="outlined" label={areaName(id)} />
                            ))}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>{formatDateTime(user.lastLoginAt)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        <Tooltip title="Bearbeiten">
                          <IconButton size="small" aria-label={`${user.displayName} bearbeiten`} onClick={() => setEditing(user)}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={canControl(me.user, user) ? "Passwort zurücksetzen" : sharedAccountHint}>
                          <span>
                            <IconButton size="small" aria-label={`Passwort von ${user.displayName} zurücksetzen`} onClick={() => confirmReset(user)} disabled={!user.active || !canControl(me.user, user)}>
                              <LockResetIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePager {...pages.pager} />
          </Card>
        )}
      </Stack>

      {editing && (
        <UserDialog
          user={editing === "new" ? undefined : editing}
          areas={areas.data ?? []}
          onClose={() => setEditing(null)}
          onCreated={setIssued}
        />
      )}
      {issued && <TemporaryPasswordDialog issued={{ ...issued.user, temporaryPassword: issued.temporaryPassword }} onClose={() => setIssued(null)} />}
    </>
  );
}
