import HistoryIcon from "@mui/icons-material/History";
import { listPlatformAuditEntries } from "../../api/gen";
import { ListPage } from "../../shared/ListPage";
import { AuditTable } from "../audit/AuditTable";

export function PlatformAuditPage() {
  return (
    <ListPage icon={<HistoryIcon />} title="Betriebsprotokoll" description="Angelegte und geänderte Vereine, ein- und ausgeschaltete App-Funktionen sowie geänderte Passwörter. Alles andere steht im Protokoll des jeweiligen Vereins.">
      <AuditTable
        scope="platform"
        load={async (query, signal) => (await listPlatformAuditEntries({ query, signal, throwOnError: true })).data}
      />
    </ListPage>
  );
}
