import type { Survey } from "../../api/gen";
import { formatDate } from "../../shared/format";

// The token stays behind "#", so it is never sent to a server as part of an address.
export const surveyLink = (tenantId: string, token: string) => `${window.location.origin}/umfrage/${tenantId}#${token}`;

export function surveyMessage(survey: Survey, link: string, reminder: boolean): string {
  const about = `der Umfrage „${survey.name}“`;
  return [
    "Hallo,",
    reminder ? `bitte denk an die Teilnahme an ${about}. Wer schon geantwortet hat, muss nichts mehr tun.` : `bitte nimm an ${about} teil.`,
    survey.description,
    `Antworten ist bis ${survey.deadline ? formatDate(survey.deadline) : "zum Ende der Frist"} möglich.${survey.mandatory ? " Die Teilnahme ist Pflicht." : ""}`,
    link,
    survey.anonymous
      ? "Die Umfrage ist anonym. Bitte antworte nur einmal."
      : "Bitte gib den Namen des Mitglieds an und die E-Mail-Adresse, die der Verein kennt. Eltern antworten für jedes Kind einzeln, mit dem Namen des Kindes.",
  ].join("\n\n");
}
