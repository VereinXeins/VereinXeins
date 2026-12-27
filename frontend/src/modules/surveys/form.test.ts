import type { SurveyItem, SurveyValue } from "../../api/gen";
import { answersToSend, describeItem, duplicate, newItem, pages, problemOf, valueText, visited } from "./form";
import cases from "./visited.testdata.json";

const byQuestion = (values: SurveyValue[]) => Object.fromEntries(values.map((v) => [v.questionId, v]));

describe("visited", () => {
  it.each(cases)("$name", ({ items, values, visited: expected }) => {
    expect(visited(items as SurveyItem[], byQuestion(values)).map((i) => i.id)).toEqual(expected);
  });
});

describe("pages", () => {
  it("starts a page per section", () => {
    const [a, s, b] = [newItem("text"), newItem("section"), newItem("text")];
    expect(pages([a, s, b], {})).toEqual([{ section: undefined, questions: [a] }, { section: s, questions: [b] }]);
    expect(pages([s, b], {})).toEqual([{ section: s, questions: [b] }]);
  });
});

describe("problemOf", () => {
  it("accepts 0 but no blank texts", () => {
    const nps = { ...newItem("nps"), required: true };
    expect(problemOf(nps, { questionId: nps.id, number: 0 })).toBeUndefined();
    const text = { ...newItem("text"), required: true };
    expect(problemOf(text, { questionId: text.id, text: " " })).toBeDefined();
    expect(answersToSend([text], { [text.id]: { questionId: text.id, text: " " } })).toEqual([]);
  });

  it("wants every statement rated", () => {
    const likert = { ...newItem("likert"), required: true, statements: [{ id: "a", label: "A" }, { id: "b", label: "B" }] };
    expect(problemOf(likert, { questionId: likert.id, statements: [{ statementId: "a", optionId: "x" }] })).toBeDefined();
  });
});

describe("describeItem", () => {
  it("tells settings and branches", () => {
    const later = { ...newItem("text"), title: "Was?" };
    const item = { ...newItem("choice"), title: "Kommst du?", required: true, options: [{ id: "a", label: "Ja", goTo: later.id }, { id: "b", label: "Nein", goTo: "end" }] };
    expect(describeItem([item, later], 0)).toBe("Kommst du? (Auswahl, Pflicht) · Ja → Frage 2, Nein → Ende");
  });
});

describe("duplicate", () => {
  it("uses new IDs everywhere", () => {
    const item = newItem("likert");
    const ids = (i: SurveyItem) => [i.id, ...i.options!.map((o) => o.id), ...i.statements!.map((s) => s.id)];
    expect(new Set([...ids(item), ...ids(duplicate(item))]).size).toBe(14);
  });
});

describe("valueText", () => {
  it("shows answers of every type", () => {
    const options = [{ id: "a", label: "See" }, { id: "b", label: "Halle" }];
    const text = (item: Partial<SurveyItem>, value: Partial<SurveyValue>) =>
      valueText({ id: "q", type: "text", title: "", required: false, ...item }, { questionId: "q", ...value });
    expect(text({ type: "choice", options }, { optionIds: ["a"], other: "Zelt" })).toBe("See, Sonstiges: Zelt");
    expect(text({ type: "ranking", options }, { optionIds: ["b", "a"] })).toBe("1. Halle, 2. See");
    expect(text({ type: "likert", options, statements: [{ id: "s", label: "Schön" }] }, { statements: [{ statementId: "s", optionId: "a" }] })).toBe("Schön: See");
    expect(text({ type: "date" }, { date: "2027-05-01" })).toBe("01.05.2027");
    expect(text({ type: "rating", levels: 5 }, { number: 4 })).toBe("4 von 5");
    expect(text({ type: "nps" }, { number: 0 })).toBe("0");
    expect(text({ format: "number" }, { number: 0.001 })).toBe("0,001");
    expect(text({}, { text: "Hallo" })).toBe("Hallo");
  });
});
