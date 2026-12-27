import type { Survey, SurveyInvitation } from "../../api/gen";
import { formatDate } from "../../shared/format";

// The token stays behind "#", so it is never sent to a server as part of an address.
export const surveyLink = (tenantId: string, token: string) => `${window.location.origin}/umfrage/${tenantId}#${token}`;

export function surveyMessage(survey: Survey, invitation: SurveyInvitation, link: string, reminder: boolean): string {
  const { name, guardianName } = invitation;
  const about = `der Umfrage „${survey.name}“`;
  const forChild = guardianName ? ` für ${name}` : "";
  return [
    `Hallo ${guardianName ?? name},`,
    reminder ? `wir haben${forChild} noch keine Antwort zu ${about}.` : `bitte nimm${forChild} an ${about} teil.`,
    survey.description,
    `Antworten ist bis ${survey.deadline ? formatDate(survey.deadline) : "zum Ende der Frist"} möglich.${survey.mandatory ? " Die Teilnahme ist Pflicht." : ""}`,
    link,
    "Der Link ist persönlich, bitte nicht weitergeben.",
  ].join("\n\n");
}
