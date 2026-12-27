import Button from "@mui/material/Button";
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
import { useInfiniteQuery } from "@tanstack/react-query";

import type { AuditPage } from "../../api/gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { UserAvatar } from "../../shared/UserAvatar";

const PAGE_SIZE = 50;

type Props = {
  // Separates the cached entries of the logs from each other.
  scope: string;
  load: (query: { limit: number; before?: number }, signal: AbortSignal) => Promise<AuditPage>;
};

export function AuditTable({ scope, load }: Props) {
  const audit = useInfiniteQuery({
    queryKey: ["audit", scope],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam, signal }) => load({ limit: PAGE_SIZE, before: pageParam }, signal),
    getNextPageParam: (last) => last.nextBefore,
  });

  const entries = audit.data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <Stack spacing={2}>
      <ErrorAlert error={audit.error} />
      {audit.isPending && <CircularProgress />}
      {audit.data && (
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
        </Card>
      )}
      {audit.hasNextPage && (
        <Button onClick={() => void audit.fetchNextPage()} loading={audit.isFetchingNextPage} sx={{ alignSelf: "center" }}>
          Ältere Einträge laden
        </Button>
      )}
    </Stack>
  );
}
