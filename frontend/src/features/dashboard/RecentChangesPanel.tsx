import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { listAuditEntriesOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Panel } from "../../shared/Panel";
import { UserAvatar } from "../../shared/UserAvatar";

export function RecentChangesPanel({ tenantId }: { tenantId: string }) {
  const audit = useQuery({ ...listAuditEntriesOptions({ path: { tenantId }, query: { limit: 5 } }), staleTime: 0 });
  return (
    <Panel
      title="Zuletzt geändert"
      action={
        <Button size="small" component={Link} to={`/vereine/${tenantId}/protokoll`}>
          Protokoll
        </Button>
      }
    >
      <ErrorAlert error={audit.error} />
      <Stack spacing={2}>
        {audit.data?.entries.map((e) => (
          <Stack key={e.id} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <UserAvatar name={e.actorName || "System"} size={32} />
            <div>
              <Typography variant="body2">{e.subjectName ? `${e.summary}: ${e.subjectName}` : e.summary}</Typography>
              <Typography variant="caption" color="textSecondary">
                {e.actorName || "System"} · {formatDateTime(e.occurredAt)}
              </Typography>
            </div>
          </Stack>
        ))}
      </Stack>
    </Panel>
  );
}
