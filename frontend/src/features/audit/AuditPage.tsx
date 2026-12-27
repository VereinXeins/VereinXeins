import HistoryIcon from "@mui/icons-material/History";
import { listAuditEntries } from "../../api/gen";
import { PageHeader } from "../../shared/PageHeader";
import { useTenant } from "../auth/session";
import { AuditTable } from "./AuditTable";

export function AuditPage() {
  const { id: tenantId } = useTenant();
  return (
    <>
      <PageHeader icon={<HistoryIcon />} title="Protokoll" description="Jede Änderung wird hier unveränderlich festgehalten." />
      <AuditTable
        scope={tenantId}
        load={async (query, signal) => (await listAuditEntries({ path: { tenantId }, query, signal, throwOnError: true })).data}
      />
    </>
  );
}
