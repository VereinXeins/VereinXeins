import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";

import type { Me, MyProcessStep, MyTask, Survey, Tenant } from "../api/gen";
import { client } from "../api/gen/client.gen";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";
import { granted } from "../test-grants";

const ada = { id: 1, displayName: "Ada" };
const club: Tenant = { id: "t1", name: "TTV", kind: "club", admin: true, departments: ["board"], grants: [granted("board")], appFunctions: ["tasks", "surveys"] };
const district: Tenant = { ...club, id: "t2", name: "Bezirk Nord", kind: "district", appFunctions: ["surveys"] };

const task = (title: string, dueDate?: string): MyTask => ({
  id: title, tenant: { id: "t1", name: "TTV" }, area: { id: 1, name: "Jugend", active: true }, title, status: "open", priority: "normal", dueDate, deputy: false, stepsDone: 0, stepsTotal: 0, role: "responsible", ownSteps: [], private: false,
  task: { id: title, version: 1, title, area: { id: 1, name: "Jugend", active: true }, status: "open", priority: "normal", dueDate, officeInCharge: false, stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, labels: [] },
});
const step: MyProcessStep = { id: "st1", tenant: { id: "t1", name: "TTV" }, runId: "r1", runTitle: "Sommerausflug", title: "Bus buchen", department: "events", dueDate: "2026-12-27", claimed: false };
const survey: Survey = {
  id: "s1", version: 1, name: "Sommerfest", description: "", department: "sports", items: [], mandatory: false, anonymous: false,
  targetGroups: ["passive"], status: "running", deadline: "2027-01-08", responsible: ada, viewers: [], participants: 4, responded: 1,
};

function open(tenants: Tenant[], data: Record<string, unknown> = {}, failing: string[] = []) {
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants };
  const bodies: Record<string, unknown> = { "/api/auth/me": me, ...data };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const { pathname } = new URL(input.url);
      return Promise.resolve(new Response(JSON.stringify(bodies[pathname] ?? []), { status: failing.includes(pathname) ? 500 : 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/"] }))} />
    </Providers>,
  );
}

const requested = () => vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url).pathname);
const panel = async (title: string) => within((await screen.findByRole("heading", { name: title, level: 2 })).closest("section")!);

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T10:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("HomePage", () => {
  it("greets with the date and leads to the only club", async () => {
    open([club]);
    expect(await screen.findByText("Heute ist Montag, 28. Dezember.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Zu meinem Verein" })).toHaveAttribute("href", "/vereine/t1/uebersicht");
    expect(await screen.findByText("Für dich ist gerade nichts zu tun. Schön!")).toBeInTheDocument();
    expect(await screen.findByText("In nächster Zeit steht nichts an.")).toBeInTheDocument();
  });

  it("leaves out tasks and calendar without the app functions", async () => {
    open([{ ...club, appFunctions: [] }]);
    expect(await screen.findByRole("heading", { name: "Dein Verein" })).toBeInTheDocument();
    expect(screen.queryByText("Deine Aufgaben")).not.toBeInTheDocument();
    expect(screen.queryByText("Kalender")).not.toBeInTheDocument();
    expect(requested()).not.toContain("/api/my-tasks");
  });

  it("says in words which tasks are late and opens the rest in place", async () => {
    open([club], { "/api/my-tasks": [task("Halle", "2026-12-25"), task("Kasse", "2026-12-28"), task("Flyer", "2027-02-01"), task("Pokale"), task("Netze")] });
    const tasks = await panel("Deine Aufgaben");
    expect(await tasks.findByRole("link", { name: /Halle.*seit 3 Tagen überfällig/ })).toHaveAttribute("href", "/vereine/t1/aufgaben/Halle");
    expect(tasks.getByRole("link", { name: /Kasse.*heute fällig/ })).toBeInTheDocument();
    expect(tasks.queryByRole("link", { name: /Netze/ })).not.toBeInTheDocument();
    fireEvent.click(tasks.getByRole("button", { name: "Alle 5 Aufgaben anzeigen" }));
    expect(tasks.getByRole("link", { name: /Netze/ })).toHaveFocus();
  });

  it("shows process steps between the tasks and in the calendar", async () => {
    open([{ ...club, appFunctions: ["tasks", "processes"] }], {
      "/api/my-tasks": [task("Halle", "2026-12-25"), task("Flyer", "2027-02-01")],
      "/api/my-process-steps": [step, { ...step, id: "st2", title: "Fremd", tenant: { id: "gone", name: "Alt" } }],
    });
    const tasks = await panel("Deine Aufgaben");
    const bus = await tasks.findByRole("link", { name: /Bus buchen.*seit gestern überfällig.*Sommerausflug.*für das Ressort Veranstaltungen/ });
    expect(bus).toHaveAttribute("href", "/vereine/t1/prozesse/r1");
    expect(tasks.getAllByRole("link").map((l) => l.textContent?.slice(0, 5))).toEqual(["Halle", "Bus b", "Flyer"]);
    const calendar = await panel("Kalender");
    fireEvent.click(calendar.getByRole("button", { name: "Sonntag, 27. Dezember: 1 Eintrag" }));
    expect(calendar.getByRole("link", { name: /Bus buchen.*Sommerausflug, überfällig/ })).toBeInTheDocument();
  });

  it("asks for process steps only where the app function is on", async () => {
    open([club]);
    await screen.findByText("Für dich ist gerade nichts zu tun. Schön!");
    expect(requested()).not.toContain("/api/my-process-steps");
  });

  it("does not say that nothing is to do when only the steps failed", async () => {
    open([{ ...club, appFunctions: ["tasks", "processes"] }], { "/api/my-process-steps": { code: "internal", message: "Kaputt." }, "/api/my-tasks": [task("Halle")] }, ["/api/my-process-steps"]);
    const tasks = await panel("Deine Aufgaben");
    expect(await tasks.findByText("Kaputt.")).toBeInTheDocument();
    expect(tasks.getByRole("link", { name: /Halle/ })).toBeInTheDocument();
  });

  it("collects tasks and survey deadlines of all clubs in the calendar", async () => {
    open([club, district], { "/api/my-tasks": [task("Halle", "2026-12-25"), task("Kasse", "2026-12-28")], "/api/tenants/t2/surveys": [survey, { ...survey, id: "s2", status: "draft", deadline: undefined }] });
    const calendar = await panel("Kalender");
    expect(await calendar.findByRole("link", { name: /Sommerfest.*Freitag, 8. Januar 2027.*letzter Tag für Antworten · Bezirk Nord/ })).toHaveAttribute("href", "/vereine/t2/umfragen/s1");
    expect(calendar.getByRole("link", { name: /Kasse.*Heute, Montag, 28. Dezember.*Aufgabe · TTV/ })).toBeInTheDocument();
    expect(calendar.queryByRole("link", { name: /Halle/ })).not.toBeInTheDocument();

    fireEvent.click(calendar.getByRole("button", { name: "Freitag, 25. Dezember: 1 Eintrag" }));
    expect(calendar.getByRole("heading", { name: "Freitag, 25. Dezember" })).toHaveFocus();
    expect(calendar.getByRole("link", { name: /Halle.*Aufgabe, überfällig/ })).toBeInTheDocument();
    expect(calendar.queryByRole("link", { name: /Sommerfest/ })).not.toBeInTheDocument();

    fireEvent.click(calendar.getByRole("button", { name: "Zeigen, was als Nächstes kommt" }));
    expect(calendar.getByRole("heading", { name: "Als Nächstes" })).toHaveFocus();

    fireEvent.click(calendar.getByRole("button", { name: "Nächster Monat: Januar" }));
    expect(calendar.getByRole("heading", { name: "Januar 2027" })).toBeInTheDocument();
    expect(calendar.getByRole("button", { name: "Freitag, 8. Januar 2027: 1 Eintrag" })).toBeInTheDocument();
    fireEvent.click(calendar.getByRole("button", { name: "Zurück zu heute" }));
    expect(calendar.getByRole("heading", { name: "Dezember 2026" })).toBeInTheDocument();
  });

  it("hides cached tasks of a club the person has lost access to", async () => {
    open([club, { ...district, appFunctions: ["tasks"] }], { "/api/my-tasks": [task("Halle", "2026-12-28"), { ...task("Pokale"), tenant: { id: "gone", name: "Alt" } }] });
    const tasks = await panel("Deine Aufgaben");
    expect(await tasks.findByRole("link", { name: /Halle/ })).toBeInTheDocument();
    expect(screen.queryByText("Pokale")).not.toBeInTheDocument();
  });

  it("does not claim that nothing is due when something failed to load", async () => {
    open([club], { "/api/my-tasks": { code: "internal", message: "Es ist ein Fehler aufgetreten." } }, ["/api/my-tasks"]);
    expect(await screen.findByText("Im Kalender fehlt gerade etwas. Bitte lade die Seite neu.")).toBeInTheDocument();
    expect(screen.getByText("Es ist ein Fehler aufgetreten.")).toBeInTheDocument();
    expect(screen.queryByText(/nichts zu tun|steht nichts an/)).not.toBeInTheDocument();
  });

  it("keeps the way into the clubs when their details fail", async () => {
    open([club, district], { "/api/overview": { code: "internal", message: "Kaputt." } }, ["/api/overview"]);
    const clubs = await panel("Deine Vereine");
    expect(await clubs.findByText("Kaputt.")).toBeInTheDocument();
    expect(clubs.getByRole("link", { name: "Bezirk Nord" })).toHaveAttribute("href", "/vereine/t2/uebersicht");
  });
});
