import type { SurveyItem, SurveyItemType, SurveyTextFormat, SurveyValue } from "../../api/gen";
import { formatDate } from "../../shared/format";

export const toEnd = "end";
export const maxItems = 100;
export const npsLevels = Array.from({ length: 11 }, (_, i) => i);

export const itemTypeLabel: Record<SurveyItemType, string> = {
  choice: "Auswahl",
  text: "Text oder Zahl",
  rating: "Bewertung",
  date: "Datum",
  ranking: "Rangfolge",
  likert: "Likert (Aussagen bewerten)",
  nps: "Net Promoter Score",
  section: "Abschnitt",
};

export const formatLabel: Record<SurveyTextFormat, string> = { short: "Kurzer Text", long: "Langer Text", number: "Zahl" };

export const newLabels = (...labels: string[]) => labels.map((label) => ({ id: crypto.randomUUID(), label }));

export function newItem(type: SurveyItemType): SurveyItem {
  const item: SurveyItem = { id: crypto.randomUUID(), type, title: "", required: false };
  switch (type) {
    case "choice":
    case "ranking":
      return { ...item, options: newLabels("", "") };
    case "likert":
      return {
        ...item,
        statements: newLabels(""),
        options: newLabels("Stimme gar nicht zu", "Stimme nicht zu", "Neutral", "Stimme zu", "Stimme voll zu"),
      };
    case "text":
      return { ...item, format: "short" };
    case "rating":
      return { ...item, levels: 5 };
    case "nps":
      return { ...item, title: "Wie wahrscheinlich ist es, dass du uns weiterempfiehlst?" };
    default:
      return item;
  }
}

export function duplicate(item: SurveyItem): SurveyItem {
  return {
    ...item,
    id: crypto.randomUUID(),
    options: item.options?.map((o) => ({ ...o, id: crypto.randomUUID() })),
    statements: item.statements?.map((s) => ({ ...s, id: crypto.randomUUID() })),
  };
}

export const isBranching = (item: SurveyItem) => Boolean(item.goTo) || Boolean(item.options?.some((o) => o.goTo));

export const withoutBranching = (item: SurveyItem): SurveyItem => ({
  ...item,
  goTo: undefined,
  options: item.options?.map((o) => ({ ...o, goTo: undefined })),
});

// Only later items are possible targets. A section jumps after its last question, so its own questions are none.
export function possibleTargets(items: SurveyItem[], index: number): SurveyItem[] {
  let first = index + 1;
  if (items[index]?.type === "section") {
    while (first < items.length && items[first]?.type !== "section") {
      first++;
    }
  }
  return items.slice(first);
}

// Moving or deleting items can leave jumps that lead backwards or nowhere.
export function dropImpossibleTargets(items: SurveyItem[]): { items: SurveyItem[]; dropped: boolean } {
  let dropped = false;
  const cleaned = items.map((item, i) => {
    const targets = new Set([toEnd, ...possibleTargets(items, i).map((t) => t.id)]);
    const keep = (goTo?: string) => {
      if (!goTo || targets.has(goTo)) {
        return goTo;
      }
      dropped = true;
      return undefined;
    };
    return { ...item, goTo: keep(item.goTo), options: item.options?.map((o) => ({ ...o, goTo: keep(o.goTo) })) };
  });
  return { items: cleaned, dropped };
}

// Number of a question or section as shown to people, counted separately like in the messages of the server.
export function itemNumber(items: SurveyItem[], index: number): number {
  const isSection = items[index]?.type === "section";
  return items.slice(0, index + 1).filter((i) => (i.type === "section") === isSection).length;
}

export function itemName(items: SurveyItem[], index: number): string {
  const item = items[index];
  return `${item?.type === "section" ? "Abschnitt" : "Frage"} ${itemNumber(items, index)}`;
}

// Tells everything about an item, so that changes by someone else are visible.
export function describeItem(items: SurveyItem[], index: number): string {
  const item = items[index];
  if (!item) {
    return "";
  }
  const target = (goTo?: string) => {
    const to = items.findIndex((i) => i.id === goTo);
    return goTo ? ` → ${to < 0 ? "Ende" : itemName(items, to)}` : "";
  };
  const settings = [
    itemTypeLabel[item.type],
    item.required && "Pflicht",
    item.multiple && "mehrere Antworten",
    item.allowOther && "mit „Sonstiges“",
    item.format && formatLabel[item.format],
    item.levels && `${item.levels} Sterne`,
  ].filter(Boolean);
  return [
    `${item.title}${target(item.goTo)} (${settings.join(", ")})`,
    item.description,
    item.statements?.map((s) => s.label).join(", "),
    item.options?.map((o) => o.label + target(o.goTo)).join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}

export type Values = Record<string, SurveyValue | undefined>;

const sectionBefore = (items: SurveyItem[], index: number) => items.slice(0, index).findLast((i) => i.type === "section");

function nextAfter(item: SurveyItem, value: SurveyValue | undefined): string | undefined {
  if (item.type === "section") {
    return undefined;
  }
  const chosen = value?.optionIds;
  const option = item.type === "choice" && !item.multiple && chosen?.length === 1 ? item.options?.find((o) => o.id === chosen[0]) : undefined;
  return option?.goTo || item.goTo;
}

// Has the same rules as visited in backend/internal/modules/surveys/answering.go, see visited.testdata.json.
export function visited(items: SurveyItem[], values: Values): SurveyItem[] {
  const out: SurveyItem[] = [];
  let jumped = false;
  let i = 0;
  for (let item = items[i]; item; item = items[i]) {
    let target: string | undefined = item.type === "section" && !jumped ? sectionBefore(items, i)?.goTo : undefined;
    if (!target) {
      out.push(item);
      target = nextAfter(item, values[item.id]);
    }
    jumped = Boolean(target);
    if (target === toEnd) {
      break;
    }
    const next: number = target ? items.findIndex((other) => other.id === target) : i + 1;
    // Never happens with forms the server accepted, but a preview must not hang.
    if (next < i) {
      break;
    }
    i = next;
  }
  return out;
}

export type Page = { section?: SurveyItem; questions: SurveyItem[] };

// Every section is a page of its own.
export function pages(items: SurveyItem[], values: Values): Page[] {
  const out: Page[] = [];
  for (const item of visited(items, values)) {
    const isSection = item.type === "section";
    const section = isSection ? item : sectionBefore(items, items.indexOf(item));
    let page = out.at(-1);
    if (!page || page.section !== section) {
      page = { section, questions: [] };
      out.push(page);
    }
    if (!isSection) {
      page.questions.push(item);
    }
  }
  return out;
}

export function isAnswered(value: SurveyValue | undefined): value is SurveyValue {
  return Boolean(
    value &&
      (value.optionIds?.length || value.other?.trim() || value.text?.trim() || value.number !== undefined || value.date || value.statements?.length),
  );
}

export function problemOf(item: SurveyItem, value: SurveyValue | undefined): string | undefined {
  if (value?.other !== undefined && value.other.trim() === "") {
    return "Bitte „Sonstiges“ ausfüllen.";
  }
  if (!item.required) {
    return undefined;
  }
  if (!isAnswered(value)) {
    return "Bitte beantworte diese Frage.";
  }
  if (item.type === "likert" && value.statements?.length !== item.statements?.length) {
    return "Bitte wähle zu jeder Aussage eine Antwort.";
  }
  return undefined;
}

export const answersToSend = (items: SurveyItem[], values: Values): SurveyValue[] =>
  visited(items, values)
    .map((i) => values[i.id])
    .filter(isAnswered);

const rounded = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 20 });
// For calculated figures. What people typed in must stay as it is.
export const formatRounded = (n: number) => rounded.format(n);
export const formatExact = (n: number) => exact.format(n);

export function valueText(item: SurveyItem, value: SurveyValue): string {
  const label = (id: string) => item.options?.find((o) => o.id === id)?.label ?? "";
  switch (item.type) {
    case "choice":
      return [...(value.optionIds ?? []).map(label), ...(value.other ? [`Sonstiges: ${value.other}`] : [])].join(", ");
    case "ranking":
      return (value.optionIds ?? []).map((id, i) => `${i + 1}. ${label(id)}`).join(", ");
    case "likert":
      return (value.statements ?? []).map((s) => `${item.statements?.find((t) => t.id === s.statementId)?.label}: ${label(s.optionId)}`).join("; ");
    case "date":
      return value.date ? formatDate(value.date) : "";
    case "rating":
      return `${value.number} von ${item.levels}`;
    default:
      return value.number === undefined ? (value.text ?? "") : formatExact(value.number);
  }
}
