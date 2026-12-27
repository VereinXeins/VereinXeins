import MonitorHeartOutlinedIcon from "@mui/icons-material/MonitorHeartOutlined";

import { PageHeader } from "../../shared/PageHeader";
import { StatusCard } from "../status/StatusCard";

export function StatusPage() {
  return (
    <>
      <PageHeader icon={<MonitorHeartOutlinedIcon />} title="Systemstatus" description="Zeigt, ob die App gerade richtig läuft. Die Anzeige aktualisiert sich von selbst." />
      <StatusCard />
    </>
  );
}
