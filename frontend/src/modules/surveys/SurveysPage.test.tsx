import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, Survey, Tenant } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { dayFromToday } from "./deadline";
import { granted } from "../../test-grants";

const draft: Survey = {
  id: "s1", version: 3, name: "Weihnachtsfeier", description: "Wir planen das Essen.", department: "sports",
  items: [{ id: "q1", type: "choice", title: "Kommst du?", required: true, options: [{ id: "o1", label: "Ja" }, { id: "o2", label: "Nein" }] }], mandatory: true, anonymous: false, targetGroups: ["passive"],
  status: "draft", responsible: { id: 1, displayName: "Sven" }, viewers: [], participants: 0, responded: 0,
};

function open(surveys: Survey[], access: Partial<Tenant> = {}, at = "/vereine/t1/umfragen", single = draft) {
  const departments = access.departments ?? ["sports"];
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", role: "contributor", admin: false, departments, grants: departments.map((d) => granted(d, "members.read", "surveys.create")), modules: ["surveys"], ...access };
  const me: Me = { user: { id: 1, version: 1, username: "sven@example.org", displayName: "Sven", operator: false, mustChangePassword: false }, tenants: [tenant] };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname;
      const body = path.endsWith("/auth/me")
        ? me
        : path.endsWith("/surveys") && input.method === "GET"
          ? surveys
          : path.endsWith("/viewer-candidates")
            ? [{ id: 2, displayName: "Zoe" }]
            : path.includes("/surveys")
              ? single
              : path.endsWith("/health")
                ? {}
                : [];
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient();
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: [at] }))} />
    </Providers>,
  );
}

const sent = async (method: string) =>
  vi.mocked(fetch).mock.calls.map(([input]) => input as Request).find((r) => r.method === method)?.clone().json();
const dialogClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("SurveysPage", () => {
  it("offers only departments that may create surveys", async () => {
    open([], { departments: ["sports", "youth"], grants: [granted("sports", "members.read"), granted("youth", "surveys.create")] }, "/vereine/t1/umfragen/neu");
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: /Ressort/ }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("creates a survey", async () => {
    open([]);
    fireEvent.click(await within(await screen.findByRole("main")).findByRole("link", { name: "Umfrage anlegen" }));
    expect(await screen.findByText("Der Name fehlt noch.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Sommerfest" } });
    expect(screen.getByText("Die Beschreibung fehlt noch.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Beschreibung/), { target: { value: "Wer kommt?" } });
    fireEvent.change(screen.getByLabelText(/^Antwortoption 1 \*|^Antwortoption 1$/), { target: { value: "Ja" } });
    fireEvent.click(screen.getByRole("button", { name: "Passive Mitglieder" }));
    const save = screen.getByRole("button", { name: "Speichern" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Antwortoption 2 \*|^Antwortoption 2$/), { target: { value: "Nein" } });
    fireEvent.click(screen.getByRole("switch", { name: "Anonym" }));
    expect(screen.getByRole("switch", { name: "Teilnahme ist Pflicht" })).toBeDisabled();
    expect(save).toBeDisabled();
    expect(screen.getByText("Frage 1 hat noch keinen Text.")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: /^Frage/ }), { target: { value: "Kommst du?" } });
    expect(screen.getByText("Alles Nötige ist ausgefüllt.")).toBeInTheDocument();
    fireEvent.click(save);
    expect(await within(await screen.findByRole("main")).findByRole("link", { name: "Umfrage anlegen" })).toBeInTheDocument();
    expect(await sent("POST")).toMatchObject({
      name: "Sommerfest", description: "Wer kommt?", department: "sports", 
      items: [{ type: "choice", title: "Kommst du?", options: [{ label: "Ja" }, { label: "Nein" }] }], mandatory: false, anonymous: true, targetGroups: ["passive"],
    });
  });

  it("builds a branch and removes it when it would lead backwards", async () => {
    open([draft], {}, "/vereine/t1/umfragen/s1/bearbeiten");
    fireEvent.click(await screen.findByRole("button", { name: "Frage oder Abschnitt hinzufügen" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Text oder Zahl" }));
    const second = within(screen.getByRole("region", { name: "Frage 2" }));
    fireEvent.change(second.getByRole("textbox", { name: /^Frage/ }), { target: { value: "Was bringst du mit?" } });
    fireEvent.click(within(screen.getByRole("region", { name: "Frage 1" })).getByRole("switch", { name: "Verzweigung" }));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Bei Antwortoption 1 weiter mit" }));
    fireEvent.click(screen.getByRole("option", { name: "Frage 2: Was bringst du mit?" }));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Bei Antwortoption 2 weiter mit" }));
    fireEvent.click(screen.getByRole("option", { name: "Ende der Umfrage" }));
    fireEvent.click(screen.getByRole("button", { name: "Frage 1 nach unten" }));
    expect(screen.getByText(/wurden entfernt/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(async () => expect(await sent("PUT")).toBeDefined());
    const body = (await sent("PUT")) as Survey;
    expect(body.version).toBe(3);
    expect(body.items.map((i) => i.title)).toEqual(["Was bringst du mit?", "Kommst du?"]);
    expect(body.items[1]?.options).toEqual([{ id: "o1", label: "Ja" }, { id: "o2", label: "Nein", goTo: "end" }]);
  });

  it("shows the whole saved form if someone else changed it", async () => {
    open([draft], {}, "/vereine/t1/umfragen/s1/bearbeiten");
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: "Neu" } });
    const normal = vi.mocked(fetch).getMockImplementation()!;
    const theirs: Survey = { ...draft, version: 4, items: [{ ...draft.items[0]!, required: false, multiple: true }] };
    let answerSave = () => {};
    vi.mocked(fetch).mockImplementation((input, init) => {
      const { method, url } = input as Request;
      const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
      if (method === "PUT") {
        return new Promise((resolve) => (answerSave = () => resolve(reply({ code: "outdated", message: "Veraltet." }, 409))));
      }
      return url.endsWith("/surveys/s1") ? Promise.resolve(reply(theirs)) : normal(input, init);
    });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    // Nothing typed in while saving could be lost.
    await waitFor(() => expect(screen.getByLabelText(/^Name/).closest("[inert]")).not.toBeNull());
    await waitFor(async () => expect(await sent("PUT")).toBeDefined());
    answerSave();
    expect(await screen.findByText("Frage 1: Kommst du? (Auswahl, mehrere Antworten) · Ja, Nein")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trotzdem speichern" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/).closest("[inert]")).toBeNull();
  });

  it("does not grow beyond 100 items", async () => {
    const items = Array.from({ length: 100 }, (_, i) => ({ id: `q${i}`, type: "date" as const, title: "Wann?", required: false }));
    const full = { ...draft, items };
    open([full], {}, "/vereine/t1/umfragen/s1/bearbeiten", full);
    expect(await screen.findByRole("button", { name: "Frage 1 kopieren" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Frage oder Abschnitt hinzufügen" })).toBeDisabled();
  });

  it("shows a preview", async () => {
    open([draft], {}, "/vereine/t1/umfragen/s1/bearbeiten");
    fireEvent.click(await screen.findByRole("button", { name: "Vorschau" }));
    expect(screen.getByRole("radio", { name: "Ja" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Ja" }));
    fireEvent.click(screen.getByRole("button", { name: "Vorschau beenden" }));
    await dialogClosed();
    expect(await sent("PUT")).toBeUndefined();
  });

  it("starts with 14 days and refuses less than 8 for mandatory surveys", async () => {
    open([draft]);
    fireEvent.click(await screen.findByRole("button", { name: "Starten" }));
    const deadline = screen.getByLabelText(/Frist/);
    expect(deadline).toHaveValue(dayFromToday(14));
    fireEvent.change(deadline, { target: { value: dayFromToday(7) } });
    expect(screen.getByRole("button", { name: "Starten" })).toBeDisabled();
    fireEvent.change(deadline, { target: { value: dayFromToday(8) } });
    const start = screen.getByRole("button", { name: "Starten" });
    await waitFor(() => expect(start).toBeEnabled());
    fireEvent.click(start);
    await dialogClosed();
    expect(await sent("POST")).toEqual({ version: 3, deadline: dayFromToday(8) });
  });

  it("only lets the access of a started survey be changed", async () => {
    open([{ ...draft, status: "running", deadline: "2027-01-20", participants: 12, responded: 5 }]);
    expect(await screen.findByText("Antworten: 5")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Starten" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Bearbeiten" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zugriff" }));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Personen" }));
    fireEvent.click(await screen.findByRole("option", { name: "Zoe" }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await dialogClosed();
    expect(await sent("PUT")).toEqual({ version: 3, userIds: [2] });
  });

  it("offers only what the departments of the responsible person allow", async () => {
    open([draft], { departments: ["youth"] });
    expect(await screen.findByRole("link", { name: "Bearbeiten" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Starten" })).not.toBeInTheDocument();
  });

  it("keeps access management without any department", async () => {
    open([draft], { departments: [] });
    expect(await screen.findByRole("button", { name: "Zugriff" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Bearbeiten" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Starten" })).not.toBeInTheDocument();
  });

  it("does not open the editor or request members without any department", async () => {
    open([draft], { departments: [] }, "/vereine/t1/umfragen/s1/bearbeiten");
    await waitFor(() => expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument());
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([input]) => input instanceof Request && input.url.endsWith("/members"))).toBe(false);
  });

  it("is read-only for people with access", async () => {
    open([{ ...draft, responsible: { id: 2, displayName: "Zoe" } }], { departments: [] });
    expect(await screen.findByText("Weihnachtsfeier")).toBeInTheDocument();
    for (const name of ["Umfrage anlegen", "Starten", "Bearbeiten", "Zugriff"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });

  it("filters by status", async () => {
    const running: Survey = { ...draft, id: "s2", name: "Sommerfest", status: "running", deadline: "2027-01-20" };
    open([draft, running]);
    expect(await screen.findByText("Weihnachtsfeier")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Läuft (1)" }));
    await waitFor(() => expect(screen.queryByText("Weihnachtsfeier")).not.toBeInTheDocument());
    expect(screen.getByText("Sommerfest")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Beendet (0)" }));
    fireEvent.click(await screen.findByRole("button", { name: "Alle anzeigen" }));
    expect(await screen.findByText("Weihnachtsfeier")).toBeInTheDocument();
  });

  it("takes the filter from the address", async () => {
    open([draft], {}, "/vereine/t1/umfragen?status=closed");
    expect(await screen.findByText("Keine Umfragen mit dem Status „Beendet“")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Beendet (0)" })).toHaveAttribute("aria-pressed", "true");
  });

  it("is hidden while the module is off", async () => {
    open([draft], { modules: [] });
    expect(await screen.findByRole("heading", { name: "Hallo Sven" })).toBeInTheDocument();
    expect(screen.queryByText("Umfragen")).not.toBeInTheDocument();
  });
});

describe("dayFromToday", () => {
  it("counts days in Germany", () => {
    expect(dayFromToday(0, new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-02");
    expect(dayFromToday(8, new Date("2027-03-26T22:30:00Z"))).toBe("2027-04-03");
  });
});
