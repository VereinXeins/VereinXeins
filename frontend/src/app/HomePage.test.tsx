import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";

import type { Me, MyProcessStep, MyTask, Survey, TaskStep, Tenant } from "../api/gen";
import { client } from "../api/gen/client.gen";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";
import { granted } from "../test-grants";

const ada = { id: 1, displayName: "Ada" };
const club: Tenant = { id: "t1", name: "TTV", kind: "club", admin: true, departments: ["board"], grants: [granted("board")], appFunctions: ["tasks", "surveys"] };
const district: Tenant = { ...club, id: "t2", name: "Bezirk Nord", kind: "district", appFunctions: ["surveys"] };

const task = (title: string, dueDate?: string): MyTask => ({
  id: title, tenant: { id: "t1", name: "TTV" }, area: { id: 1, name: "Jugend", active: true }, title, status: "open", priority: "normal", dueDate, nextDue: dueDate, deputy: false, stepsDone: 0, stepsTotal: 0, role: "responsible", ownSteps: [], private: false,
  task: { id: title, version: 1, title, area: { id: 1, name: "Jugend", active: true }, status: "open", priority: "normal", dueDate, officeInCharge: false, stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, labels: [] },
});
const own = (id: string, title: string, dueDate?: string): TaskStep => ({ id, title, done: false, dueDate, canCheck: true });
const private_ = (title: string, dueDate?: string): MyTask => ({ ...task(title, dueDate), tenant: { id: "p1", name: "Privat" }, private: true });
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
      // A tick is answered with the changed task.
      const ticked = input.method === "PUT" ? { task: task(pathname.split("/")[5]!).task, comments: [], steps: [] } : [];
      return Promise.resolve(new Response(JSON.stringify(bodies[pathname] ?? ticked), { status: failing.includes(pathname) ? 500 : 200, headers: { "Content-Type": "application/json" } }));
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

  it("shows what is next and the calendar even without a club that uses tasks", async () => {
    open([{ ...club, appFunctions: [] }], { "/api/my-tasks": [private_("Vorlesen", "2026-12-28")] });
    const next = await panel("Jetzt dran");
    expect(await next.findByRole("link", { name: /Privat.*Vorlesen.*heute fällig/ })).toHaveAttribute("href", "/?karte=p1.Vorlesen");
    expect(await screen.findByRole("heading", { name: "Kalender" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Zu meinem Verein" })).toBeInTheDocument();
    const query = vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url)).find((url) => url.pathname === "/api/my-tasks")!.search;
    expect(query).toBe("?includePrivate=true");
  });

  it("orders clubs and private tasks by due date, then priority", async () => {
    open([club], {
      "/api/my-tasks": [task("Pokale"), task("Flyer", "2027-02-01"), task("Netze", "2026-12-27"), private_("Vorlesen", "2026-12-27"), { ...task("Halle", "2026-12-25") }, { ...task("Kasse", "2026-12-27"), priority: "very_important" }],
    });
    const next = await panel("Jetzt dran");
    await next.findByRole("link", { name: /Halle/ });
    fireEvent.click(next.getByRole("button", { name: "Alle 6 Aufgaben anzeigen" }));
    const rows = next.getAllByRole("link").map((l) => l.getAttribute("href")!.split(".").at(-1));
    expect(rows).toEqual(["Halle", "Kasse", "Netze", "Vorlesen", "Flyer", "Pokale"]);
    const lock = within(next.getByRole("link", { name: /Vorlesen/ }));
    expect(lock.getByRole("img", { name: "Privat" })).toBeInTheDocument();
    expect(lock.queryByText("Privat", { selector: "p" })).not.toBeInTheDocument();
  });

  it("leaves out ideas and keeps waiting tasks apart until they are due", async () => {
    const waiting = (title: string, dueDate?: string): MyTask => ({ ...task(title, dueDate), status: "waiting", waitingFor: "Gemeinde" });
    open([club], {
      "/api/my-tasks": [
        { ...task("Traum", "2026-12-01"), status: "idea", role: "step", ownSteps: [own("s1", "Träumen")] }, waiting("Antrag", "2026-12-29"), waiting("Schlüssel"), waiting("Zuschuss", "2026-12-28"),
        { ...waiting("Zelt", "2027-01-05"), nextDue: "2026-12-27" },
        { ...waiting("Fest"), role: "step", ownSteps: [own("s2", "Girlanden")] },
      ],
    });
    const next = await panel("Jetzt dran");
    expect(await next.findByRole("link", { name: /Zuschuss.*nachhaken bei Gemeinde/ })).toBeInTheDocument();
    expect(next.getByRole("link", { name: /Zelt.*wartet auf Gemeinde/ })).toBeInTheDocument();
    expect(next.queryByRole("link", { name: /Zelt.*nachhaken/ })).not.toBeInTheDocument();
    const later = within(next.getByRole("heading", { name: "Wartet auf andere", level: 3 }).parentElement!);
    expect(later.getAllByRole("link").map((l) => decodeURI(l.getAttribute("href")!).split(".").at(-1))).toEqual(["Antrag", "Schlüssel"]);
    expect(later.getByRole("link", { name: /Antrag.*wartet auf Gemeinde/ })).toBeInTheDocument();
    expect(later.queryByRole("link", { name: /Fest/ })).not.toBeInTheDocument();
    expect(next.getByRole("checkbox", { name: "Girlanden" })).toBeInTheDocument();
    expect(next.queryByText(/Traum|Träumen/)).not.toBeInTheDocument();
  });

  it("shows own steps to tick off for deputies and step owners, not for who is responsible", async () => {
    const steps = [own("s1", "Bälle holen", "2026-12-29"), own("s2", "Netz spannen")];
    open([club], {
      "/api/my-tasks": [
        { ...task("Halle", "2027-02-01"), nextDue: "2026-12-26", ownSteps: [own("s9", "Schlüssel", "2026-12-26")] },
        { ...task("Turnier"), role: "step", nextDue: "2026-12-29", ownSteps: steps },
        { ...task("Feier", "2027-01-05"), role: "deputy", deputy: true, ownSteps: [own("s3", "Kuchen")] },
      ],
    });
    const next = await panel("Jetzt dran");
    const halle = await next.findByRole("link", { name: /Halle.*seit 2 Tagen überfällig.*Teilschritt „Schlüssel“/ });
    expect(next.getAllByRole("link")[0]).toBe(halle);
    expect(next.queryByRole("checkbox", { name: "Schlüssel" })).not.toBeInTheDocument();
    expect(next.getByRole("link", { name: /Feier.*Vertretung/ })).not.toHaveTextContent("Teilschritt");
    expect(next.getByRole("checkbox", { name: "Kuchen" })).toBeInTheDocument();
    expect(next.getByRole("checkbox", { name: "Netz spannen" })).toBeInTheDocument();
    const box = next.getByRole("checkbox", { name: "Bälle holen" });
    expect(box.closest("a")).toBeNull();

    const loads = () => requested().filter((path) => path === "/api/my-tasks").length;
    const before = loads();
    fireEvent.click(box);
    await vi.waitFor(() => expect(loads()).toBe(before + 1));
    const sent = vi.mocked(fetch).mock.calls.map(([input]) => input as Request).find((r) => r.url.endsWith("/steps/s1"))!;
    expect(await sent.json()).toEqual({ version: 1, title: "Bälle holen", done: true });
  });

  it("says why a step could not be ticked off and loads again", async () => {
    open([club], { "/api/my-tasks": [{ ...task("Turnier"), role: "step", ownSteps: [own("s1", "Bälle holen")] }], "/api/tenants/t1/tasks/Turnier/steps/s1": { code: "outdated", message: "Inzwischen geändert." } }, ["/api/tenants/t1/tasks/Turnier/steps/s1"]);
    const next = await panel("Jetzt dran");
    fireEvent.click(await next.findByRole("checkbox", { name: "Bälle holen" }));
    expect(await next.findByText("Inzwischen geändert.")).toBeInTheDocument();
    await vi.waitFor(() => expect(requested().filter((path) => path === "/api/my-tasks")).toHaveLength(2));
  });

  it("locks all boxes while one step is saved", async () => {
    open([club], { "/api/my-tasks": [{ ...task("Turnier"), role: "step", ownSteps: [own("s1", "Netz"), own("s2", "Pfosten")] }] });
    const next = await panel("Jetzt dran");
    const netz = await next.findByRole("checkbox", { name: "Netz" });
    // The saving is held back, so that the state in between can be looked at.
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(fetch).mockImplementation(async (input) => {
      if ((input as Request).url.includes("/steps/")) await held;
      return answer(input);
    });
    fireEvent.click(netz);
    await vi.waitFor(() => expect(next.getByRole("checkbox", { name: "Pfosten" })).toBeDisabled());
    release();
    await vi.waitFor(() => expect(next.getByRole("checkbox", { name: "Pfosten" })).toBeEnabled());
  });

  it("moves the keyboard focus to a neighbour when a ticked step disappears", async () => {
    const turnier: MyTask = { ...task("Turnier"), role: "step", ownSteps: [own("s1", "Netz"), own("s2", "Pfosten"), own("s3", "Netzkante")] };
    const list = [turnier];
    open([club], { "/api/my-tasks": list });
    const next = await panel("Jetzt dran");
    const tick = async (name: string, then: () => void) => {
      const box = await next.findByRole("checkbox", { name });
      await vi.waitFor(() => expect(box).toBeEnabled());
      box.focus();
      fireEvent.click(box);
      then();
    };

    await tick("Pfosten", () => (turnier.ownSteps = [own("s1", "Netz"), own("s3", "Netzkante")]));
    await vi.waitFor(() => expect(next.getByRole("checkbox", { name: "Netzkante" })).toHaveFocus());
    await tick("Netzkante", () => (turnier.ownSteps = [own("s1", "Netz")]));
    await vi.waitFor(() => expect(next.getByRole("checkbox", { name: "Netz" })).toHaveFocus());
    await tick("Netz", () => (turnier.ownSteps = []));
    await vi.waitFor(() => expect(next.getByRole("link", { name: /Turnier/ })).toHaveFocus());
  });

  it("moves the focus to the heading when the whole entry disappears", async () => {
    const list = [{ ...task("Turnier"), role: "step" as const, ownSteps: [own("s1", "Netz")] }];
    open([club], { "/api/my-tasks": list });
    const next = await panel("Jetzt dran");
    const box = await next.findByRole("checkbox", { name: "Netz" });
    box.focus();
    fireEvent.click(box);
    list.pop();
    await vi.waitFor(() => expect(next.getByRole("heading", { name: "Jetzt dran" })).toHaveFocus());
  });

  it("leaves the focus alone when the person has moved on", async () => {
    const list = [{ ...task("Turnier"), role: "step" as const, ownSteps: [own("s1", "Netz"), own("s2", "Pfosten")] }];
    open([club], { "/api/my-tasks": list });
    const next = await panel("Jetzt dran");
    const box = await next.findByRole("checkbox", { name: "Netz" });
    box.focus();
    fireEvent.click(box);
    list[0]!.ownSteps = [own("s2", "Pfosten")];
    const elsewhere = screen.getByRole("link", { name: "Zu meinem Verein" });
    elsewhere.focus();
    await vi.waitFor(() => expect(next.queryByRole("checkbox", { name: "Netz" })).not.toBeInTheDocument());
    await vi.waitFor(() => expect(next.getByRole("checkbox", { name: "Pfosten" })).toBeEnabled());
    expect(elsewhere).toHaveFocus();
  });

  it("puts own step deadlines and private tasks into the calendar", async () => {
    open([club], {
      "/api/my-tasks": [{ ...task("Turnier", "2027-01-20"), role: "step", nextDue: "2026-12-29", ownSteps: [own("s1", "Bälle holen", "2026-12-29")] }, { ...task("Fest", "2026-12-31"), role: "step", ownSteps: [own("s2", "Kisten holen")] }, private_("Vorlesen", "2026-12-30")],
    });
    const calendar = await panel("Kalender");
    expect(await calendar.findByRole("link", { name: /Bälle holen.*Morgen.*Teilschritt von „Turnier“/ })).toHaveAttribute("href", "/?karte=t1.Turnier");
    expect(calendar.getByRole("link", { name: /Privat.*Vorlesen.*Aufgabe/ })).toHaveAttribute("href", "/?karte=p1.Vorlesen");
    expect(calendar.getByRole("link", { name: /Kisten holen.*31\. Dezember.*Teilschritt von „Fest“/ })).toBeInTheDocument();
    expect(calendar.queryByRole("link", { name: /20\. Januar/ })).not.toBeInTheDocument();
  });

  it("says in words which tasks are late and opens the rest in place", async () => {
    open([club], { "/api/my-tasks": [task("Halle", "2026-12-25"), task("Kasse", "2026-12-28"), task("Flyer", "2027-02-01"), task("Pokale"), task("Netze")] });
    const tasks = await panel("Jetzt dran");
    expect(await tasks.findByRole("link", { name: /Halle.*seit 3 Tagen überfällig/ })).toHaveAttribute("href", "/?karte=t1.Halle");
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
    const tasks = await panel("Jetzt dran");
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
    const tasks = await panel("Jetzt dran");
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
    open([club, { ...district, appFunctions: ["tasks"] }], { "/api/my-tasks": [task("Halle", "2026-12-28"), { ...task("Pokale"), tenant: { id: "gone", name: "Alt" } }, private_("Vorlesen")] });
    const tasks = await panel("Jetzt dran");
    expect(await tasks.findByRole("link", { name: /Halle/ })).toBeInTheDocument();
    expect(tasks.getByRole("link", { name: /Vorlesen/ })).toBeInTheDocument();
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
