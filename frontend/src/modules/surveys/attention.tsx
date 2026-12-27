import EditNoteIcon from "@mui/icons-material/EditNote";
import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";

import type { Survey, Tenant } from "../../api/gen";
import type { AttentionItem } from "../../features/dashboard/AttentionPanel";
import { canCreateSurveys } from "./access";
import { daysLeft } from "./deadline";

const endsSoonDays = 3;

function endsSoonTitle(days: number): string {
  if (days < 0) {
    return "Frist der Umfrage abgelaufen";
  }
  return days === 0 ? "Umfrage endet heute" : days === 1 ? "Umfrage endet morgen" : `Umfrage endet in ${days} Tagen`;
}

export function surveyAttention(tenant: Tenant, userId: number, surveys: Survey[]): AttentionItem[] {
  const list = `/vereine/${tenant.id}/umfragen`;
  return surveys
    .filter((s) => s.responsible.id === userId)
    .flatMap((s): AttentionItem[] => {
      const page = `${list}/${s.id}`;
      if (s.dueReminder) {
        return [{ key: s.id, icon: <NotificationsActiveOutlinedIcon />, title: `${s.dueReminder}. Erinnerung fällig`, text: s.name, to: page }];
      }
      if (s.status === "running" && s.deadline && daysLeft(s.deadline) <= endsSoonDays) {
        return [{ key: s.id, icon: <EventOutlinedIcon />, title: endsSoonTitle(daysLeft(s.deadline)), text: s.name, to: page }];
      }
      if (s.status === "draft" && canCreateSurveys(tenant)) {
        return [{ key: s.id, icon: <EditNoteIcon />, title: "Umfrage noch nicht gestartet", text: s.name, to: list }];
      }
      return [];
    });
}
