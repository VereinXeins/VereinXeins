import type { SurveyStatus } from "../../api/gen";

export const statusLabel: Record<SurveyStatus, string> = { draft: "Entwurf", running: "Läuft", closed: "Beendet" };

// Kept in the URL, so going back from a survey leads to the same list.
export type SurveyFilters = { status?: SurveyStatus };

export function parseSurveyFilters({ status }: Record<string, unknown>): SurveyFilters {
  return { status: typeof status === "string" && Object.hasOwn(statusLabel, status) ? (status as SurveyStatus) : undefined };
}

// The answer whose details are open.
export type AnswerSearch = { antwort?: string };

export const parseAnswerSearch = ({ antwort }: Record<string, unknown>): AnswerSearch => ({
  antwort: typeof antwort === "string" ? antwort : undefined,
});
