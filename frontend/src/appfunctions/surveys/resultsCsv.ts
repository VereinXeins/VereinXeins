import type { Survey, SurveyItem, SurveyQuestionResult, SurveyResults, SurveyValue } from "../../api/gen";
import { csvText, toCsv } from "../../shared/csv";
import { formatDate } from "../../shared/format";
import { itemNumber } from "./form";

const number = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 20, useGrouping: false });
const time = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

type Column = { title: string; cell: (value: SurveyValue) => string };

function columnsOf(items: SurveyItem[], item: SurveyItem, index: number): Column[] {
  const title = `${itemNumber(items, index)}. ${item.title}`;
  const label = (id: string) => item.options?.find((o) => o.id === id)?.label ?? "";
  switch (item.type) {
    case "section":
      return [];
    case "choice":
      return [{ title, cell: (v) => csvText([...(v.optionIds ?? []).map(label), ...(v.other ? [`Sonstiges: ${v.other}`] : [])].join(", ")) }];
    case "ranking":
      return [{ title, cell: (v) => (v.optionIds ?? []).map((id, i) => `${i + 1}. ${label(id)}`).join(", ") }];
    case "likert":
      return (item.statements ?? []).map((s) => ({
        title: `${title} – ${s.label}`,
        cell: (v) => csvText(label(v.statements?.find((chosen) => chosen.statementId === s.id)?.optionId ?? "")),
      }));
    case "date":
      return [{ title, cell: (v) => (v.date ? formatDate(v.date) : "") }];
    default:
      return [{ title, cell: (v) => (v.number === undefined ? csvText(v.text ?? "") : number.format(v.number)) }];
  }
}

function singleAnswers({ items }: Survey, { answers }: SurveyResults, withEmail: boolean): string[][] {
  const questions = items.flatMap((item, i) => columnsOf(items, item, i).map((column) => ({ ...column, id: item.id })));
  return [
    ["Eingegangen", "Name", ...(withEmail ? ["E-Mail"] : []), "Zugeordnet zu", "Zählt", ...questions.map((q) => csvText(q.title))],
    ...answers.map((a) => [
      time.format(new Date(a.receivedAt)).replace(",", ""),
      csvText(a.name),
      ...(withEmail ? [csvText(a.email ?? "")] : []),
      csvText(a.member?.name ?? ""),
      a.counted ? "ja" : "nein",
      ...questions.map((q) => {
        const value = a.values.find((v) => v.questionId === q.id);
        return value ? q.cell(value) : "";
      }),
    ]),
  ];
}

function sums(item: SurveyItem, title: string, result: SurveyQuestionResult): string[][] {
  const row = (answer: string, count: string, statement = "") => [csvText(title), csvText(statement), answer, count];
  const texts = result.texts.map((text) => row(csvText(item.type === "choice" ? `Sonstiges: ${text}` : text), "1"));
  const counts = result.counts
    .filter((c) => c.key !== "other" || texts.length === 0)
    .map((c) => {
      const answer = item.type === "date" ? formatDate(c.key) : item.type === "text" ? number.format(Number(c.key)) : csvText(c.label);
      return item.type === "ranking"
        ? row(`${answer} (mittlerer Platz)`, c.averageRank === undefined ? "" : number.format(c.averageRank))
        : row(answer, String(c.count));
    });
  return [...counts, ...texts, ...result.statements.flatMap((s) => s.counts.map((c) => row(csvText(c.label), String(c.count), s.label)))];
}

// Anonymous surveys only give sums, because the combination of answers could reveal who wrote them.
export function resultsCsv(survey: Survey, results: SurveyResults, withEmail: boolean): string {
  if (!survey.anonymous) {
    return toCsv(singleAnswers(survey, results, withEmail));
  }
  const rows = results.questions.flatMap((q) => {
    const index = survey.items.findIndex((i) => i.id === q.questionId);
    const item = survey.items[index];
    return item ? sums(item, `${itemNumber(survey.items, index)}. ${item.title}`, q) : [];
  });
  return toCsv([["Frage", "Aussage", "Antwort", "Anzahl"], ...rows]);
}
