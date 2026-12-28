import type { MailReason, SurveyMail, SurveyRecipient } from "../../api/gen";
import { formatDateTime } from "../../shared/format";

const reasonLabel: Record<MailReason, string> = {
  refused: "vom Mailserver abgelehnt, prüfe die Adresse",
  too_late: "der Mailserver war einen Tag lang nicht erreichbar",
  no_address: "keine E-Mail-Adresse hinterlegt",
  not_allowed: "möchte keine E-Mails",
  member_inactive: "Mitglied ist nicht mehr aktiv",
  channel_off: "der Kanal E-Mail war ausgeschaltet",
  not_needed: "nicht mehr nötig",
  test_only: "im Testbetrieb gehen E-Mails nur an Konten eures Vereins",
};

export const unreachedLabel = (reason: MailReason, count: number) => `${count} ohne E-Mail: ${reasonLabel[reason]}`;

export function mailLabel({ status, reason, settledAt }: SurveyMail): string {
  const why = reason ? `: ${reasonLabel[reason]}` : "";
  switch (status) {
    case "waiting":
      return "E-Mail wartet auf den Versand";
    case "sent":
      return `E-Mail verschickt am ${formatDateTime(settledAt)}`;
    case "failed":
      return `E-Mail fehlgeschlagen${why}`;
    case "dropped":
      return `Keine E-Mail${why}`;
  }
}

export const canRepeat = (mail: SurveyMail) => mail.status === "failed" || (mail.status === "dropped" && mail.reason !== "not_needed");

export function mailCounts(recipients: SurveyRecipient[]) {
  const count = (status: SurveyMail["status"]) => recipients.filter((r) => r.invitation?.status === status).length;
  return { waiting: count("waiting"), sent: count("sent"), failed: count("failed"), dropped: count("dropped") };
}
