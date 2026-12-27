import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Me, PublicSurvey, Survey, SurveyInvitation, SurveyResults } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { surveyMessage } from "./message";

const options = [{ id: "o1", label: "Ja" }, { id: "o2", label: "Nein" }];
const survey: Survey = {
  id: "s1", version: 2, name: "Sommerfest", description: "Wir planen das Essen.", department: "sports", options, multipleChoice: false,
  mandatory: true, targetGroups: ["passive"], status: "running", deadline: "2027-03-15", responsible: { id: 1, displayName: "Sven" },
  viewers: [], participants: 2, responded: 1,
};
const jonas: SurveyInvitation = { name: "Jonas Jung", guardianName: "Julia Jung", email: "julia@example.org", token: "geheim" };
const results: SurveyResults = {
  options: [{ id: "o1", label: "Ja", count: 1 }, { id: "o2", label: "Nein", count: 0 }],
  answers: [{ name: "Mia Fantasie", respondedAt: "2027-03-02T10:00:00Z", optionIds: ["o1"] }],
};
const me: Me = {
  user: { id: 1, username: "sven@example.org", displayName: "Sven", operator: false, mustChangePassword: false },
  tenants: [{ id: "t1", name: "TTV", kind: "club", role: "contributor", departments: ["sports"], modules: ["surveys"] }],
};

function open(at: string, routes: Record<string, unknown>) {
  const all: Record<string, unknown> = { "GET /api/auth/me": me, "GET /api/health": {}, ...routes };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const body = all[`${input.method} ${new URL(input.url).pathname}`];
      return Promise.resolve(
        new Response(JSON.stringify(body ?? { code: "not_found", message: "Dieser Link ist nicht gültig." }), {
          status: body ? 200 : 404,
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

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("SurveyPage", () => {
  const api = "/api/tenants/t1/surveys/s1";

  it("offers reminder texts and records the reminder", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const due = { ...survey, dueReminder: 1 };
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: due, [`GET ${api}/invitations`]: { open: [jonas] }, [`GET ${api}/results`]: results, [`POST ${api}/reminders`]: survey,
    });
    fireEvent.click(await screen.findByRole("button", { name: "Nachricht für Jonas Jung kopieren" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/Hallo Julia Jung,.*für Jonas Jung noch keine Antwort.*\/umfrage\/t1#geheim/s)));
    fireEvent.click(screen.getByRole("button", { name: "Als erinnert markieren" }));
    await waitFor(() => expect(requests().some((r) => r.method === "POST")).toBe(true));
    expect(await requests().find((r) => r.method === "POST")!.clone().json()).toEqual({ number: 1 });
    // Someone may have answered while the reminders were being sent.
    await waitFor(() => {
      for (const path of ["/invitations", "/results"]) {
        expect(requests().filter((r) => r.url.endsWith(path))).toHaveLength(2);
      }
    });
  });

  it("shows results but no links to people with access", async () => {
    open("/vereine/t1/umfragen/s1", {
      [`GET ${api}`]: { ...survey, responsible: { id: 2, displayName: "Zoe" } }, [`GET ${api}/results`]: { ...results, missing: ["Paul Fantasie"] },
    });
    expect(await screen.findByText("Mia Fantasie")).toBeInTheDocument();
    expect(screen.getByText("1 von 2 haben geantwortet.")).toBeInTheDocument();
    expect(screen.getByText("Paul Fantasie")).toBeInTheDocument();
    expect(screen.queryByText("Verteilen")).not.toBeInTheDocument();
    expect(requests().some((r) => r.url.endsWith("/invitations"))).toBe(false);
  });

  it("removes names and answers once access is withdrawn", async () => {
    const { queryClient, routes } = open("/vereine/t1/umfragen/s1", { [`GET ${api}`]: { ...survey, status: "closed" }, [`GET ${api}/results`]: results });
    expect(await screen.findByText("Mia Fantasie")).toBeInTheDocument();
    delete routes[`GET ${api}/results`];
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.queryByText("Mia Fantasie")).not.toBeInTheDocument());
    delete routes[`GET ${api}`];
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.queryByText("Sommerfest")).not.toBeInTheDocument());
  });

  it("addresses members directly in the invitation", () => {
    const text = surveyMessage(survey, { name: "Mia Fantasie", token: "x" }, "https://example.org/umfrage/t1#x", false);
    expect(text).toMatch(/^Hallo Mia Fantasie,\n\nbitte nimm an der Umfrage „Sommerfest“ teil\./);
    expect(text).toContain("15.03.2027");
    expect(text).toContain("Pflicht");
  });
});

describe("PublicSurveyPage", () => {
  const api = "/api/public/tenants/t1/survey";
  const shown: PublicSurvey = {
    name: "Sommerfest", description: "Wir planen das Essen.", options, multipleChoice: false, mandatory: false, deadline: "2027-03-15", closed: false,
  };

  it("answers without signing in", async () => {
    open("/umfrage/t1#geheim", { "GET /api/auth/me": undefined, [`POST ${api}`]: shown, [`POST ${api}/response`]: { ...shown, ownOptionIds: ["o2"] } });
    expect(await screen.findByRole("heading", { name: "Sommerfest" })).toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Absenden" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Ja" }));
    fireEvent.click(screen.getByRole("radio", { name: "Nein" }));
    fireEvent.click(send);
    expect(await screen.findByText(/deine Antwort ist gespeichert: Nein/)).toBeInTheDocument();
    expect(await requests().find((r) => r.url.endsWith("/response"))!.clone().json()).toEqual({ token: "geheim", optionIds: ["o2"] });
    expect(requests().some((r) => r.url.includes("geheim") || r.url.endsWith("/auth/me"))).toBe(false);
  });

  it("lets several options be chosen if allowed", async () => {
    open("/umfrage/t1#geheim", { [`POST ${api}`]: { ...shown, multipleChoice: true }, [`POST ${api}/response`]: { ...shown, ownOptionIds: ["o1", "o2"] } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Ja" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Nein" }));
    fireEvent.click(screen.getByRole("button", { name: "Absenden" }));
    expect(await screen.findByText(/gespeichert: Ja, Nein/)).toBeInTheDocument();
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
