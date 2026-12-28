import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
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
import { useState } from "react";

import type { Member } from "../../api/gen";
import { listMembersOptions } from "../../api/gen/@tanstack/react-query.gen";
import { EmptyState } from "../../shared/EmptyState";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { targetGroupLabel } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { TablePager } from "../../shared/TablePager";
import { usePages } from "../../shared/usePages";
import { UserAvatar } from "../../shared/UserAvatar";
import { useTenant } from "../auth/session";
import { canEditMembers } from "./access";
import { ImportDialog } from "./import/ImportDialog";
import { MemberDialog } from "./MemberDialog";

export function MembersPage() {
  const tenant = useTenant();
  const editable = canEditMembers(tenant);
  const members = useQuery(listMembersOptions({ path: { tenantId: tenant.id } }));
  const [editing, setEditing] = useState<Member | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const pages = usePages(members.data);

  return (
    <>
      <PageHeader
        icon={<GroupsOutlinedIcon />}
        title="Mitglieder"
        description={`Die Mitglieder von ${tenant.name}. Sie brauchen kein Konto.`}
        action={
          editable && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ flexShrink: 0 }}>
              <Button variant="outlined" startIcon={<UploadFileOutlinedIcon />} onClick={() => setImporting(true)}>
                Mitglieder importieren
              </Button>
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
                Mitglied anlegen
              </Button>
            </Stack>
          )
        }
      />
      <Stack spacing={2}>
        <ErrorAlert error={members.error} />
        {members.isPending && <CircularProgress />}
        {members.data?.length === 0 && (
          <EmptyState icon={<GroupsOutlinedIcon />} title="Noch keine Mitglieder angelegt" text="Mitglieder und ihre Zielgruppen bestimmen, wer zum Beispiel zu Umfragen eingeladen wird." />
        )}
        {members.data && members.data.length > 0 && (
          <Card>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>Zielgruppen</TableCell>
                    <TableCell>Kontakt</TableCell>
                    {editable && <TableCell align="right" />}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pages.rows.map((m) => (
                    <TableRow key={m.id} hover sx={{ opacity: m.active ? 1 : 0.85 }}>
                      <TableCell>
                        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                          <UserAvatar name={`${m.firstName} ${m.lastName}`} size={36} />
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {m.firstName} {m.lastName}
                          </Typography>
                          {!m.active && <Chip size="small" variant="outlined" label="inaktiv" />}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
                          {m.targetGroups.length === 0
                            ? "–"
                            : m.targetGroups.map((g) => <Chip key={g} size="small" variant="outlined" color="secondary" label={targetGroupLabel[g]} />)}
                        </Stack>
                      </TableCell>
                      <TableCell sx={{ color: "text.secondary" }}>
                        {m.guardianName && <div>Elternteil: {m.guardianName}</div>}
                        {m.email && <div>{m.email}</div>}
                        {m.phone && <div>{m.phone}</div>}
                        {!m.guardianName && !m.email && !m.phone && "–"}
                      </TableCell>
                      {editable && (
                        <TableCell align="right">
                          <Tooltip title="Bearbeiten">
                            <IconButton size="small" aria-label={`${m.firstName} ${m.lastName} bearbeiten`} onClick={() => setEditing(m)}>
                              <EditOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePager {...pages.pager} />
          </Card>
        )}
      </Stack>
      {editing && <MemberDialog member={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
