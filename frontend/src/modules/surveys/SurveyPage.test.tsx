import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, PublicSurvey, Survey, SurveyDistribution, SurveyItem, SurveyResults } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { surveyMessage } from "./message";
import { granted } from "../../test-grants";

const options = [{ id: "o1", label: "Ja" }, { id: "o2", label: "Nein" }];
const items: SurveyItem[] = [{ id: "q1", type: "choice", title: "Kommst du?", required: true, options }];
const chose = (id: string) => [{ questionId: "q1", optionIds: [id] }];
const survey: Survey = {
  id: "s1", version: 2, name: "Sommerfest", description: "Wir planen das Essen.", department: "sports", items,
  mandatory: true, anonymous: false, targetGroups: ["passive"], status: "running", deadline: "2027-03-15", responsible: { id: 1, displayName: "Sven" },
  viewers: [], participants: 2, responded: 1,
};
const distribution: SurveyDistribution = {
  token: "geheim",
  mailsPaused: false,
  recipients: [
    { participantId: "p1", name: "Jonas Jung", guardianName: "Julia Jung", email: "julia@example.org", answered: false },
    { participantId: "p2", name: "Mia Fantasie", email: "mia@example.org", answered: true },
  ],
};
const results: SurveyResults = {
  version: 4,
  counted: 2,
  questions: [
    {
      questionId: "q1", answered: 2, statements: [], texts: [],
      counts: [{ key: "o1", label: "Ja", count: 1 }, { key: "o2", label: "Nein", count: 1 }],
    },
  ],
  answers: [
    { id: "a1", name: "Mia Fantasie", member: { participantId: "p2", name: "Mia Fantasie" }, receivedAt: "2027-03-02T10:00:00Z", values: chose("o1"), counted: true },
    { id: "a2", name: "mia fantasie", member: { participantId: "p2", name: "Mia Fantasie" }, receivedAt: "2027-03-02T11:00:00Z", values: chose("o2"), counted: false },
    { id: "a3", name: "Joni Jung", receivedAt: "2027-03-02T12:00:00Z", values: chose("o2"), counted: true },
  ],
};
const me: Me = {
  user: { id: 1, version: 1, username: "sven@example.org", displayName: "Sven", operator: false, mustChangePassword: false },
  tenants: [{ id: "t1", name: "TTV", kind: "club", role: "contributor", admin: false, departments: ["sports"], grants: [granted("sports", "members.read", "surveys.create")], modules: ["surveys"] }],
};

function open(at: string, routes: Record<string, unknown>) {
  const all: Record<string, unknown> = { "GET /api/auth/me": me, "GET /api/health": {}, ...routes };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const body = all[`${input.method} ${new URL(input.url).pathname}`];
      return Promise.resolve(
        new Response(body === null ? null : JSON.stringify(body ?? { code: "not_found", message: "Dieser Link ist nicht gültig." }), {
          status: body === null ? 204 : body ? 200 : 404,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: [at] }))} />
    </Providers>,
  );
  return { queryClient, routes: all };
}

const requests = () => vi.mocked(fetch).mock.calls.map(([input]) => input as Request);

beforeAll(() => {
  client.setConfig({ baseUrl: "http://localhost" });
  Element.prototype.scrollIntoView = vi.fn();
});
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("SurveyPage", () => {
  const api = "/api/tenants/t1/surveys/s1";

  it("names the channels the club uses", async () => {
    const running = { [`GET ${api}`]: survey, [`GET ${api}/distribution`]: distribution, [`GET ${api}/results`]: results };
    open("/vereine/t1/umfragen/s1", {
      ...running,
      "GET /api/tenants/t1/channels": [
        { channel: "whatsapp", version: 2, used: true, note: "Gruppe Eltern" },
        { channel: "signal", version: 1, used: false, note: "" },
      ],
    });
    const list = within(await screen.findByRole("list", { name: "Eure Kanäle" }));
    expect(list.getAllByRole("listitem").map((i) => i.textContent)).toEqual(["WhatsApp: Gruppe Eltern"]);
  });

  it("says so if the club has not chosen any channel", async () => {
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: survey, [`GET ${api}/distribution`]: distribution, [`GET ${api}/results`]: results,
      "GET /api/tenants/t1/channels": [{ channel: "signal", version: 1, used: false, note: "" }],
    });
    expect(await screen.findByText(/noch kein Kanal eingestellt/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nachricht kopieren" })).toBeInTheDocument();
  });

  it("offers reminder texts and records the reminder", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const due = { ...survey, dueReminder: 1 };
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: due, [`GET ${api}/distribution`]: distribution, [`GET ${api}/results`]: results, [`POST ${api}/reminders`]: survey,
    });
    fireEvent.click(await screen.findByRole("button", { name: "Nachricht kopieren" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/denk an die Teilnahme.*\/umfrage\/t1#geheim/s)));
    await screen.findByText("Joni Jung");
    const loaded = (path: string) => requests().filter((r) => r.url.endsWith(path)).length;
    const before = { distribution: loaded("/distribution"), results: loaded("/results") };
    fireEvent.click(screen.getByRole("button", { name: "Als erinnert markieren" }));
    await waitFor(() => expect(requests().some((r) => r.method === "POST")).toBe(true));
    expect(await requests().find((r) => r.method === "POST")!.clone().json()).toEqual({ number: 1 });
    // Someone may have answered while the reminders were being sent.
    await waitFor(() => {
      expect(loaded("/distribution")).toBeGreaterThan(before.distribution);
      expect(loaded("/results")).toBeGreaterThan(before.results);
    });
  });

  it("shows the invitations and sends failed ones again", async () => {
    const settledAt = "2027-03-01T08:00:00Z";
    const recipients: SurveyDistribution["recipients"] = [
      { participantId: "p1", name: "Jonas Jung", answered: false, preferredChannel: "whatsapp", mail: { id: "m1", status: "sent", settledAt } },
      { participantId: "p2", name: "Mia Fantasie", answered: false, mail: { id: "m2", status: "failed", reason: "refused", settledAt } },
      { participantId: "p3", name: "Ole Oben", answered: false, mail: { id: "m3", status: "failed", reason: "too_late", settledAt } },
      { participantId: "p4", name: "Pia Post", answered: false, mail: { id: "m4", status: "dropped", reason: "no_address", settledAt } },
      { participantId: "p5", name: "Quirin Quer", answered: false, mail: { id: "m5", status: "waiting" } },
    ];
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: survey, [`GET ${api}/distribution`]: { ...distribution, mailsPaused: true, recipients }, [`GET ${api}/results`]: results,
      [`POST ${api}/mails/repeat`]: null,
    });
    expect(await screen.findByText(/1 verschickt · 1 warten · 2 fehlgeschlagen · 1 ohne E-Mail/)).toBeInTheDocument();
    expect(screen.getByText(/Der Versand macht Pause/)).toBeInTheDocument();
    expect(screen.getByText(/3 Personen haben keine E-Mail bekommen. Bitte lade sie über einen anderen eurer Kanäle ein\./)).toBeInTheDocument();
    expect(screen.getByText("Am liebsten: WhatsApp")).toBeInTheDocument();
    expect(screen.getByText(/keine E-Mail-Adresse hinterlegt/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "E-Mail an Jonas Jung erneut senden" })).not.toBeInTheDocument();
    const repeated = async () => Promise.all(requests().filter((r) => r.method === "POST").map((r) => r.clone().json()));
    fireEvent.click(screen.getByRole("button", { name: "E-Mail an Pia Post erneut senden" }));
    await waitFor(async () => expect(await repeated()).toEqual([{ mailIds: ["m4"] }]));
    const all = screen.getByRole("button", { name: "Alle fehlgeschlagenen erneut senden" });
    await waitFor(() => expect(all).toBeEnabled());
    fireEvent.click(all);
    await waitFor(async () => expect(await repeated()).toEqual([{ mailIds: ["m4"] }, { mailIds: ["m2", "m3"] }]));
  });

  it("shows the automatic reminders and stops them", async () => {
    const automatic: Survey = { ...survey, automaticReminders: true, nextReminder: "2027-03-07", lastReminder: { number: 1, sentAt: "2027-03-04T07:00:00Z" } };
    const settledAt = "2027-03-01T08:00:00Z";
    const recipients: SurveyDistribution["recipients"] = [
      { participantId: "p1", name: "Jonas Jung", answered: false, mail: { id: "m1", status: "sent", settledAt, reminder: 1 } },
      { participantId: "p2", name: "Mia Fantasie", answered: true, mail: { id: "m2", status: "failed", reason: "refused", settledAt } },
      { participantId: "p3", name: "Pia Post", answered: false, mail: { id: "m3", status: "dropped", reason: "no_address", settledAt, reminder: 1 } },
      { participantId: "p4", name: "Ole Oben", answered: false, mail: { id: "m4", status: "dropped", reason: "not_needed", settledAt, reminder: 1 } },
    ];
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: automatic, [`GET ${api}/distribution`]: { ...distribution, recipients }, [`GET ${api}/results`]: results,
      [`PUT ${api}/automatic-reminders`]: automatic,
    });
    expect(await screen.findByText(/Die nächste geht am 07\.03\.2027 morgens an alle ohne zugeordnete Antwort/)).toBeInTheDocument();
    expect((await screen.findByText("1. Erinnerung per E-Mail:")).parentElement).toHaveTextContent("1. Erinnerung per E-Mail: 1 verschickt");
    expect(screen.getByText(/^1\. Erinnerung verschickt am/)).toBeInTheDocument();
    expect(screen.getByText(/1 Person hat keine E-Mail bekommen. Bitte erinnere sie über einen anderen eurer Kanäle\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Automatisch erinnern" }));
    await waitFor(() => expect(requests().some((r) => r.method === "PUT")).toBe(true));
    expect(await requests().find((r) => r.method === "PUT")!.clone().json()).toEqual({ version: 2, active: false });
  });

  it("shows the e-mail before the start and lets it be left out", async () => {
    const draft: Survey = { ...survey, status: "draft", deadline: undefined };
    open("/vereine/t1/umfragen", {
      "GET /api/tenants/t1/surveys": [draft],
      [`GET ${api}/invitation`]: { ready: true, subject: "Umfrage: Sommerfest", text: "Hallo Mia,", reminderText: "Hallo Mia, denk dran", reminderDays: ["2027-03-04", "2027-03-07"], reached: 24, unreached: [{ reason: "no_address", count: 6 }] },
      [`POST ${api}/start`]: survey,
    });
    fireEvent.click(await screen.findByRole("button", { name: "Starten" }));
    expect(await screen.findByText("24 Personen bekommen eine E-Mail")).toBeInTheDocument();
    expect(screen.getByText("6 ohne E-Mail: keine E-Mail-Adresse hinterlegt")).toBeInTheDocument();
    expect(screen.getByText("Hallo Mia,")).toBeInTheDocument();
    expect(screen.getByText("Hallo Mia, denk dran")).toBeInTheDocument();
    expect(screen.getByText(/automatisch am 04\.03\.2027 und am 07\.03\.2027 morgens an alle ohne zugeordnete Antwort/)).toBeInTheDocument();
    const mails = screen.getByRole("switch", { name: "Einladungen und Erinnerungen per E-Mail verschicken" });
    fireEvent.click(mails);
    expect(screen.queryByText("Hallo Mia,")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Starten" })).toBeEnabled();
    fireEvent.click(mails);
    fireEvent.click(screen.getByRole("button", { name: "Starten und einladen" }));
    await waitFor(() => expect(requests().some((r) => r.method === "POST")).toBe(true));
    expect(await requests().find((r) => r.method === "POST")!.clone().json()).toMatchObject({ version: 2, sendMails: true });
  });

  it("shows a pie and offers the answers as a file", async () => {
    const createObjectURL = vi.fn<(file: Blob) => string>(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("Umfrage Sommerfest.csv");
    });
    open("/vereine/t1/umfragen/s1", { [`GET ${api}`]: survey, [`GET ${api}/distribution`]: distribution, [`GET ${api}/results`]: results });
    expect(await screen.findByRole("img", { name: "Tortendiagramm zu Kommst du?. Ja: 1, Nein: 1" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "CSV herunterladen" }));
    expect(click).toHaveBeenCalledOnce();
    expect(await createObjectURL.mock.calls[0]?.[0].text()).toContain('"Joni Jung"');
    click.mockRestore();
  });

  it("assigns answers to members", async () => {
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: survey, [`GET ${api}/distribution`]: distribution, [`GET ${api}/results`]: results, [`PUT ${api}/answers/a3/member`]: survey,
    });
    expect(await screen.findByText("Elternteil: Julia Jung")).toBeInTheDocument();
    expect(screen.queryByText("mia@example.org")).not.toBeInTheDocument();
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Mitglied zur Antwort von Joni Jung" }));
    fireEvent.click(screen.getByRole("option", { name: "Jonas Jung" }));
    await waitFor(() => expect(requests().some((r) => r.method === "PUT")).toBe(true));
    expect(await requests().find((r) => r.method === "PUT")!.clone().json()).toEqual({ version: 4, participantId: "p1" });
  });

  it("tells members with the same name apart", async () => {
    const recipients = [...distribution.recipients, { participantId: "p3", name: "Jonas Jung", phone: "0151", answered: false }];
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: survey, [`GET ${api}/distribution`]: { ...distribution, recipients }, [`GET ${api}/results`]: results,
    });
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Mitglied zur Antwort von Joni Jung" }));
    expect(screen.getByRole("option", { name: "Jonas Jung (1, Elternteil Julia Jung, julia@example.org)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Jonas Jung (2, 0151)" })).toBeInTheDocument();
  });

  it("lists everyone and no answers if the survey is anonymous", async () => {
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: { ...survey, mandatory: false, anonymous: true },
      [`GET ${api}/distribution`]: { ...distribution, recipients: distribution.recipients.map((r) => ({ ...r, answered: false })) },
      [`GET ${api}/results`]: { ...results, answers: [] },
    });
    expect(await screen.findByText(/stehen hier immer alle Eingeladenen/)).toBeInTheDocument();
    expect(await screen.findByText(/lassen sich nicht erkennen/)).toBeInTheDocument();
    expect(screen.queryByText("Angegeben")).not.toBeInTheDocument();
  });

  it("shows results but no links to people with access", async () => {
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: { ...survey, responsible: { id: 2, displayName: "Zoe" } }, [`GET ${api}/results`]: { ...results, missing: ["Paul Fantasie"] },
    });
    expect(await screen.findAllByText("Mia Fantasie")).toHaveLength(3);
    expect(screen.getByText("Gezählte Antworten: 2, eingeladen: 2")).toBeInTheDocument();
    expect(screen.getAllByText("zählt nicht")).toHaveLength(1);
    expect(screen.getByText("Nicht zugeordnet")).toBeInTheDocument();
    expect(screen.getByText(/können: Joni Jung$/)).toBeInTheDocument();
    expect(screen.getByText("Paul Fantasie")).toBeInTheDocument();
    expect(screen.queryByText("Verteilen")).not.toBeInTheDocument();
    expect(requests().some((r) => r.url.endsWith("/distribution"))).toBe(false);
  });

  it("shows everything one person answered and moves on to the next", async () => {
    const form: SurveyItem[] = [
      { ...items[0]!, options: [options[0]!, { ...options[1]!, goTo: "end" }] },
      { id: "q2", type: "ranking", title: "Was zuerst?", required: false, options: [{ id: "r1", label: "Kuchen" }, { id: "r2", label: "Salat" }] },
      { id: "q3", type: "likert", title: "Wie war es?", required: false, options: [{ id: "l1", label: "Gut" }], statements: [{ id: "st1", label: "Musik" }, { id: "st2", label: "Essen" }] },
      { id: "q4", type: "rating", title: "Sterne?", required: false, levels: 5 },
      { id: "q5", type: "nps", title: "Empfehlung?", required: false },
      { id: "q6", type: "date", title: "Wann?", required: false },
      { id: "q7", type: "text", title: "Wie viele?", required: false, format: "number" },
      { id: "q8", type: "text", title: "Sonst noch?", required: false },
    ];
    const [mia, , joni] = results.answers;
    const full = [
      ...chose("o1"), { questionId: "q2", optionIds: ["r2", "r1"] }, { questionId: "q3", statements: [{ statementId: "st1", optionId: "l1" }] },
      { questionId: "q4", number: 4 }, { questionId: "q5", number: 0 }, { questionId: "q6", date: "2027-05-01" }, { questionId: "q7", number: 0.001 },
    ];
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: { ...survey, items: form, status: "closed" }, [`GET ${api}/distribution`]: distribution,
      [`GET ${api}/results`]: { ...results, answers: [{ ...mia!, values: full }, joni!] },
    });
    fireEvent.click(await screen.findByRole("link", { name: "Antwort von Mia Fantasie ansehen" }));

    expect(await screen.findByText("Antwort 1 von 2")).toBeInTheDocument();
    expect(screen.queryByText(/Gezählte Antworten/)).not.toBeInTheDocument();
    const answerTo = (title: string) => screen.getByRole("heading", { name: title }).parentElement!;
    expect(within(answerTo("1. Kommst du?")).getByRole("img", { name: "Gewählt" }).closest("li")).toHaveTextContent("Ja");
    expect(within(answerTo("2. Was zuerst?")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1Salat", "2Kuchen"]);
    expect(within(answerTo("3. Wie war es?")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["MusikGut", "EssenKeine Antwort"]);
    expect(answerTo("4. Sterne?")).toHaveTextContent("4 von 5");
    expect(answerTo("5. Empfehlung?")).toHaveTextContent("0 von 10");
    expect(answerTo("6. Wann?")).toHaveTextContent("01.05.2027");
    expect(answerTo("7. Wie viele?")).toHaveTextContent("0,001");
    expect(answerTo("8. Sonst noch?")).toHaveTextContent("Keine Antwort");

    fireEvent.click(screen.getByRole("button", { name: "Nächste Antwort" }));
    expect(await screen.findByText("Antwort 2 von 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Joni Jung" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nächste Antwort" })).toBeDisabled();
    // Joni's answer led to the end, so nothing else was asked.
    expect(screen.queryByRole("heading", { name: /Was zuerst/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Gesamtes Ergebnis" }));
    expect(await screen.findByText(/Gezählte Antworten/)).toBeInTheDocument();
  });

  it("names the section of a question a branch leads into", async () => {
    const form: SurveyItem[] = [
      { ...items[0]!, options: [{ ...options[0]!, goTo: "q3" }, options[1]!] },
      { id: "sec", type: "section", title: "Essen", required: false },
      { id: "q2", type: "text", title: "Vorspeise?", required: false },
      { id: "q3", type: "text", title: "Nachtisch?", required: false },
    ];
    open("/vereine/t1/umfragen/s1?antwort=a1", { [`GET ${api}`]: { ...survey, items: form, status: "closed" }, [`GET ${api}/results`]: results, [`GET ${api}/distribution`]: distribution });
    expect(await screen.findByRole("heading", { name: "3. Nachtisch?" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Essen" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Vorspeise/ })).not.toBeInTheDocument();
  });

  it("explains links to answers that do not exist", async () => {
    open("/vereine/t1/umfragen/s1?antwort=weg", { [`GET ${api}`]: { ...survey, status: "closed" }, [`GET ${api}/results`]: results, [`GET ${api}/distribution`]: distribution });
    expect(await screen.findByText("Diese Antwort gibt es nicht")).toBeInTheDocument();
  });

  it("hides the answer of a person once access is withdrawn", async () => {
    const { queryClient, routes } = open("/vereine/t1/umfragen/s1?antwort=a3", { [`GET ${api}`]: { ...survey, status: "closed" }, [`GET ${api}/results`]: results });
    expect(await screen.findByRole("heading", { name: "Joni Jung" })).toBeInTheDocument();
    delete routes[`GET ${api}/results`];
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.queryByText("Joni Jung")).not.toBeInTheDocument());
  });

  it("removes names and answers once access is withdrawn", async () => {
    const { queryClient, routes } = open("/vereine/t1/umfragen/s1", { [`GET ${api}`]: { ...survey, status: "closed" }, [`GET ${api}/results`]: results });
    expect(await screen.findByText("Joni Jung")).toBeInTheDocument();
    delete routes[`GET ${api}/results`];
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.queryByText("Joni Jung")).not.toBeInTheDocument());
    delete routes[`GET ${api}`];
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.queryByText("Sommerfest")).not.toBeInTheDocument());
  });

  it("asks for the name of the member unless the survey is anonymous", () => {
    const link = "https://example.org/umfrage/t1#x";
    const text = surveyMessage(survey, link, false);
    expect(text).toMatch(/^Hallo,\n\nbitte nimm an der Umfrage „Sommerfest“ teil\./);
    expect(text).toContain("15.03.2027");
    expect(text).toContain("Pflicht");
    expect(text).toContain("Namen des Kindes");
    expect(surveyMessage({ ...survey, anonymous: true }, link, false)).not.toContain("Namen");
  });
});

describe("PublicSurveyPage", () => {
  const api = "/api/public/tenants/t1/survey";
  const shown: PublicSurvey = {
    name: "Sommerfest", description: "Wir planen das Essen.", items, mandatory: false, anonymous: false, deadline: "2027-03-15", closed: false,
  };

  it("answers without signing in", async () => {
    open("/umfrage/t1#geheim", { "GET /api/auth/me": undefined, [`POST ${api}`]: shown, [`POST ${api}/response`]: null });
    expect(await screen.findByRole("heading", { name: "Sommerfest" })).toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Absenden" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Ja" }));
    fireEvent.click(screen.getByRole("radio", { name: "Nein" }));
    // Without a name and an e-mail address the browser does not send the form.
    fireEvent.click(send);
    expect(requests().some((r) => r.url.endsWith("/response"))).toBe(false);
    fireEvent.change(screen.getByLabelText(/Name des Mitglieds/), { target: { value: "Jonas Jung" } });
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: "julia@example.org" } });
    fireEvent.click(send);
    expect(await screen.findByText(/deine Antwort ist angekommen/)).toBeInTheDocument();
    expect(await requests().find((r) => r.url.endsWith("/response"))!.clone().json()).toEqual({
      token: "geheim", name: "Jonas Jung", email: "julia@example.org", values: chose("o2"),
    });
    expect(requests().some((r) => r.url.includes("geheim") || r.url.endsWith("/auth/me"))).toBe(false);
  });

  it("takes anonymous answers with several options", async () => {
    open("/umfrage/t1#geheim", { [`POST ${api}`]: { ...shown, anonymous: true, items: [{ ...items[0]!, multiple: true, allowOther: true }] }, [`POST ${api}/response`]: null });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Ja" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Nein" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Sonstiges" }));
    fireEvent.click(screen.getByRole("button", { name: "Absenden" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("„Sonstiges“ ausfüllen");
    fireEvent.change(screen.getByLabelText("Sonstiges zu Kommst du?"), { target: { value: "Später" } });
    fireEvent.click(screen.getByRole("button", { name: "Absenden" }));
    expect(await screen.findByText(/ist angekommen/)).toBeInTheDocument();
    expect(await requests().find((r) => r.url.endsWith("/response"))!.clone().json()).toEqual({
      token: "geheim", values: [{ questionId: "q1", optionIds: ["o1", "o2"], other: "Später" }],
    });
  });

  it("shows only the pages the answers lead to", async () => {
    const branching: SurveyItem[] = [
      { ...items[0]!, options: [options[0]!, { ...options[1]!, goTo: "end" }] },
      { id: "s1", type: "section", title: "Essen", required: false },
      { id: "q2", type: "text", title: "Wie viele Gäste?", required: true, format: "number" },
    ];
    open("/umfrage/t1#geheim", { [`POST ${api}`]: { ...shown, anonymous: true, items: branching }, [`POST ${api}/response`]: null });
    fireEvent.click(await screen.findByRole("radio", { name: "Ja" }));
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    expect(screen.getByRole("heading", { name: "Essen" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Wie viele Gäste?"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Zurück" }));
    fireEvent.click(screen.getByRole("radio", { name: "Nein" }));
    fireEvent.click(screen.getByRole("button", { name: "Absenden" }));
    expect(await screen.findByText(/ist angekommen/)).toBeInTheDocument();
    // The number of guests was typed in, but is no longer asked for.
    expect(await requests().find((r) => r.url.endsWith("/response"))!.clone().json()).toEqual({ token: "geheim", values: chose("o2") });
  });

  it("explains invalid links and closed surveys", async () => {
    open("/umfrage/t1#falsch", {});
    expect(await screen.findByText("Dieser Link ist nicht gültig.")).toBeInTheDocument();
  });

  it("disappears once the link stops working", async () => {
    const { queryClient, routes } = open("/umfrage/t1#geheim", { [`POST ${api}`]: shown });
    expect(await screen.findByText("Wir planen das Essen.")).toBeInTheDocument();
    delete routes[`POST ${api}`];
    await queryClient.invalidateQueries();
    expect(await screen.findByText("Dieser Link ist nicht gültig.")).toBeInTheDocument();
    expect(screen.queryByText("Wir planen das Essen.")).not.toBeInTheDocument();
  });

  it("takes no answers after the deadline", async () => {
    open("/umfrage/t1#geheim", { [`POST ${api}`]: { ...shown, closed: true } });
    expect(await screen.findByText(/Frist ist abgelaufen/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Absenden" })).not.toBeInTheDocument();
  });
});
