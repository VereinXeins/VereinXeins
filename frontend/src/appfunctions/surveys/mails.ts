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

export function mailLabel({ status, reason, settledAt, reminder }: SurveyMail): string {
  const what = reminder ? `${reminder}. Erinnerung` : "Einladung";
  const why = reason ? `: ${reasonLabel[reason]}` : "";
  switch (status) {
    case "waiting":
      return `${what} wartet auf den Versand`;
    case "sent":
      return `${what} verschickt am ${formatDateTime(settledAt)}`;
    case "failed":
      return `${what} fehlgeschlagen${why}`;
    case "dropped":
      return `${what} nicht verschickt${why}`;
  }
}

export const canRepeat = (mail: SurveyMail) => mail.status === "failed" || (mail.status === "dropped" && mail.reason !== "not_needed");

// Whoever answered before a reminder got none, so only the mails of the latest round are counted.
export function latestRound(recipients: SurveyRecipient[]) {
  const mails = recipients.flatMap((r) => r.mail ?? []);
  const reminder = Math.max(0, ...mails.map((m) => m.reminder ?? 0));
  const count = (status: SurveyMail["status"]) => mails.filter((m) => (m.reminder ?? 0) === reminder && m.status === status).length;
  return { reminder, waiting: count("waiting"), sent: count("sent"), failed: count("failed"), dropped: count("dropped") };
}
