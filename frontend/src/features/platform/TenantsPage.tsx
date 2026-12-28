import DomainOutlinedIcon from "@mui/icons-material/DomainOutlined";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockResetIcon from "@mui/icons-material/LockReset";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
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
import { useQuery } from "@tanstack/react-query";
import { createLink } from "@tanstack/react-router";
import { useState } from "react";

import type { ManagedTenant } from "../../api/gen";
import { listTenantsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime, tenantKindLabel } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { TablePager } from "../../shared/TablePager";
import { usePages } from "../../shared/usePages";
import { TenantIcon } from "../../shared/TenantIcon";
import { TemporaryPasswordDialog, type IssuedPassword } from "../users/TemporaryPasswordDialog";
import { ResetPasswordDialog } from "./ResetPasswordDialog";
import { TenantDialog } from "./TenantDialog";

const LinkButton = createLink(Button);

export function TenantsPage() {
  const tenants = useQuery(listTenantsOptions());
  const [editing, setEditing] = useState<ManagedTenant | "new" | null>(null);
  const pages = usePages(tenants.data);
  const [resetting, setResetting] = useState(false);
  const [issued, setIssued] = useState<IssuedPassword | null>(null);

  return (
    <>
      <PageHeader
        icon={<DomainOutlinedIcon />}
        title="Vereine"
        description="Alle Vereine und Bezirke dieser App. Ihre Inhalte sieht nur, wer dort Mitglied ist."
        action={
          <Stack direction="row" sx={{ flexWrap: { xs: "wrap", sm: "nowrap" }, flexShrink: 0, gap: 1 }}>
            <Button variant="outlined" startIcon={<LockResetIcon />} onClick={() => setResetting(true)}>
              Passwort zurücksetzen
            </Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
              Verein anlegen
            </Button>
          </Stack>
        }
      />
      <ErrorAlert error={tenants.error} />
      {tenants.isPending && <CircularProgress />}
      {tenants.data && (
        <Card>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Verein</TableCell>
                  <TableCell>Konten</TableCell>
                  <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>Angelegt</TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {pages.rows.map((tenant) => (
                  <TableRow key={tenant.id} hover sx={{ opacity: tenant.active ? 1 : 0.85 }}>
                    <TableCell sx={{ py: 1.5 }}>
                      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                        <TenantIcon kind={tenant.kind} size={36} />
                        <Box sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {tenant.name}
                            </Typography>
                            {!tenant.active && <Chip size="small" variant="outlined" label="gesperrt" />}
                          </Stack>
                          <Typography variant="caption" color="textSecondary">
                            {tenantKindLabel[tenant.kind]}
                          </Typography>
                        </Box>
                      </Stack>
                    </TableCell>
                    <TableCell>{tenant.members}</TableCell>
                    <TableCell sx={{ display: { xs: "none", sm: "table-cell" }, color: "text.secondary", whiteSpace: "nowrap" }}>{formatDateTime(tenant.createdAt)}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      <LinkButton size="small" to="/betrieb/module" search={{ verein: tenant.id }} aria-label={`Module von ${tenant.name}`} sx={{ mr: 1 }}>
                        Module
                      </LinkButton>
                      <Tooltip title="Bearbeiten">
                        <IconButton size="small" aria-label={`${tenant.name} bearbeiten`} onClick={() => setEditing(tenant)}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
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

      {editing && (
        <TenantDialog
          tenant={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onCreated={({ admin }) => setIssued({ ...admin.user, temporaryPassword: admin.temporaryPassword })}
        />
      )}
      {resetting && (
        <ResetPasswordDialog
          onClose={() => setResetting(false)}
          onReset={({ user, username, temporaryPassword }) => setIssued({ displayName: user.displayName, username, temporaryPassword })}
        />
      )}
      {issued && <TemporaryPasswordDialog issued={issued} onClose={() => setIssued(null)} />}
    </>
  );
}
