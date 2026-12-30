import type { Survey, SurveyItem, SurveyResults } from "../../api/gen";
import { resultsCsv } from "./resultsCsv";

const items: SurveyItem[] = [
  { id: "s", type: "section", title: "Fest", required: false },
  { id: "q1", type: "choice", title: "Kommst du?", required: true, allowOther: true, options: [{ id: "o1", label: "Ja" }, { id: "o2", label: "Nein" }] },
  { id: "q2", type: "text", format: "number", title: "Wie viele?", required: false },
  { id: "q3", type: "likert", title: "Meinung", required: false, statements: [{ id: "a", label: "Ort" }, { id: "b", label: "Zeit" }], options: [{ id: "g", label: "Gut" }, { id: "x", label: "Schlecht" }] },
  { id: "q4", type: "date", title: "Wann?", required: false },
  { id: "q5", type: "ranking", title: "Reihenfolge", required: false, options: [{ id: "k", label: "Kuchen" }, { id: "w", label: "Wurst" }] },
];
const survey: Survey = {
  id: "s1", version: 1, name: "Fest", description: "Ziel", department: "sports", items, mandatory: false, anonymous: false, targetGroups: ["passive"],
  status: "running", responsible: { id: 1, displayName: "Sven" }, viewers: [], participants: 2, responded: 2,
};
const results: SurveyResults = {
  version: 1,
  counted: 1,
  questions: [],
  answers: [
    {
      id: "1", name: '=HYPERLINK("x")', email: "mia@example.org", member: { participantId: "p", name: "Mia Fantasie" }, receivedAt: "2027-03-02T10:00:00", counted: true,
      values: [
        { questionId: "q1", other: "vielleicht; später" },
        { questionId: "q2", number: -1234.5 },
        { questionId: "q3", statements: [{ statementId: "b", optionId: "g" }] },
        { questionId: "q4", date: "2027-03-05" },
        { questionId: "q5", optionIds: ["w", "k"] },
      ],
    },
    { id: "2", name: "Mia", receivedAt: "2027-03-02T11:30:00", counted: false, values: [{ questionId: "q1", optionIds: ["o1"] }] },
  ],
};

describe("resultsCsv", () => {
  it("has a row for every answer", () => {
    expect(resultsCsv(survey, results, true)).toBe(
      "﻿" +
        '"Eingegangen";"Name";"E-Mail";"Zugeordnet zu";"Zählt";"1. Kommst du?";"2. Wie viele?";"3. Meinung – Ort";"3. Meinung – Zeit";"4. Wann?";"5. Reihenfolge"\r\n' +
        '"02.03.2027 10:00";"\'=HYPERLINK(""x"")";"mia@example.org";"Mia Fantasie";"ja";"Sonstiges: vielleicht; später";"-1234,5";"";"Gut";"05.03.2027";"1. Wurst, 2. Kuchen"\r\n' +
        '"02.03.2027 11:30";"Mia";"";"";"nein";"Ja";"";"";"";"";""\r\n',
    );
  });

  it("leaves out the addresses for people who may not see them", () => {
    expect(resultsCsv(survey, results, false)).not.toMatch(/E-Mail|example\.org/);
  });

  it("only has sums for anonymous surveys", () => {
    const anonymous: SurveyResults = {
      version: 1, counted: 3, answers: [],
      questions: [
        { questionId: "q1", answered: 3, statements: [], texts: ["@vielleicht"], counts: [{ key: "o1", label: "Ja", count: 2 }, { key: "o2", label: "Nein", count: 0 }, { key: "other", label: "Sonstiges", count: 1 }] },
        { questionId: "q3", answered: 1, texts: [], counts: [], statements: [{ id: "a", label: "Ort", counts: [{ key: "g", label: "Gut", count: 1 }] }] },
        { questionId: "q5", answered: 2, texts: [], statements: [], counts: [{ key: "w", label: "Wurst", count: 0, averageRank: 1.5 }] },
      ],
    };
    expect(resultsCsv({ ...survey, anonymous: true }, anonymous, true)).toBe(
      "﻿" +
        '"Frage";"Aussage";"Antwort";"Anzahl"\r\n' +
        '"1. Kommst du?";"";"Ja";"2"\r\n"1. Kommst du?";"";"Nein";"0"\r\n"1. Kommst du?";"";"Sonstiges: @vielleicht";"1"\r\n' +
        '"3. Meinung";"Ort";"Gut";"1"\r\n"5. Reihenfolge";"";"Wurst (mittlerer Platz)";"1,5"\r\n',
    );
  });
});
