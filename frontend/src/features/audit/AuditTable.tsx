import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { AuditPage } from "../../api/gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { TablePager } from "../../shared/TablePager";
import { UserAvatar } from "../../shared/UserAvatar";

type Props = {
  // Separates the cached entries of the logs from each other.
  scope: string;
  load: (query: { limit: number; before?: number }, signal: AbortSignal) => Promise<AuditPage>;
};

export function AuditTable({ scope, load }: Props) {
  const [size, setSize] = useState(25);
  // One cursor per page up to the current one; the first page has none.
  const [cursors, setCursors] = useState<(number | undefined)[]>([undefined]);
  const page = cursors.length - 1;
  const before = cursors[page];
  const audit = useQuery({
    queryKey: ["audit", scope, size, before],
    queryFn: ({ signal }) => load({ limit: size, before }, signal),
    placeholderData: keepPreviousData,
  });
  const next = audit.data?.nextBefore;
  const entries = audit.data?.entries ?? [];

  return (
    <Stack spacing={2}>
      <ErrorAlert error={audit.error} />
      {audit.isPending && <CircularProgress />}
      {(audit.data || page > 0) && (
        <Card>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Zeitpunkt</TableCell>
                  <TableCell>Person</TableCell>
                  <TableCell>Was</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {entries.map((e) => (
                  <TableRow key={e.id} hover>
                    <TableCell sx={{ whiteSpace: "nowrap", color: "text.secondary", py: 1.5, fontVariantNumeric: "tabular-nums" }}>{formatDateTime(e.occurredAt)}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
                        <UserAvatar name={e.actorName || "System"} size={26} />
                        <Typography variant="body2" sx={{ whiteSpace: "nowrap" }}>
                          {e.actorName || "System"}
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell>{e.subjectName ? `${e.summary}: ${e.subjectName}` : e.summary}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePager
            count={audit.data && next === undefined ? page * size + entries.length : -1}
            page={page}
            size={size}
            loading={audit.isPlaceholderData || !audit.data}
            onPage={(wanted) => setCursors(wanted > page ? [...cursors, next] : cursors.slice(0, -1))}
            onSize={(wanted) => {
              setSize(wanted);
              setCursors([undefined]);
            }}
          />
        </Card>
      )}
    </Stack>
  );
}
