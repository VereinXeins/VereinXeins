import type { SurveyItem, SurveyValue } from "../../api/gen";
import { answersToSend, describeItem, duplicate, missingInItems, newItem, pages, problemOf, visited } from "./form";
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

describe("missingInItems", () => {
  const choice = { ...newItem("choice"), title: "Kommst du?", options: [{ id: "a", label: "Ja" }, { id: "b", label: "Nein" }] };
  const section = { ...newItem("section"), title: "Essen" };

  it.each([
    [[choice, section], undefined],
    [[choice, newItem("text")], "Frage 2 hat noch keinen Text."],
    [[choice, newItem("section")], "Abschnitt 1 hat noch keinen Titel."],
    [[{ ...choice, options: [{ id: "a", label: " " }] }], "Frage 1: Eine Antwortoption ist noch leer."],
    [[{ ...newItem("likert"), title: "Wie war es?" }], "Frage 1: Eine Aussage ist noch leer."],
    [[section], "Es fehlt noch eine Frage."],
  ])("names the first gap", (items, expected) => {
    expect(missingInItems(items)).toBe(expected);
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
