import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Area, Me, MyProcessStep, MyTask, Task, TaskStep, Tenant, UpdateTaskStatusRequest } from "../api/gen";
import { client } from "../api/gen/client.gen";
import { dayFromToday } from "../shared/calendarDay";
import { granted } from "../test-grants";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";

const eva = { id: 1, displayName: "Eva", hasAccess: true };
const area: Area = { id: 1, version: 1, name: "Jugend", active: true };
const club = (id: string, name: string, change: Partial<Tenant> = {}): Tenant => ({
  id, name, kind: "club", admin: false, departments: ["events"], grants: [granted("events", "tasks.read", "tasks.create")], appFunctions: ["tasks", "processes"], ...change,
});
const ttv = club("t1", "TTV");
const district = club("t2", "Bezirk Nord", { kind: "district" });

const own = (title: string, change: Partial<MyTask> = {}, task: Partial<Task> = {}): MyTask => {
  const full: Task = {
    id: title, version: 3, title, area, status: "open", priority: "normal", responsible: eva, stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, labels: [], ...task,
  };
  return {
    id: title, tenant: { id: "t1", name: "TTV" }, private: false, area, title, status: full.status, priority: full.priority, dueDate: full.dueDate, nextDue: full.dueDate,
    deputy: false, stepsDone: 0, stepsTotal: 0, task: full, role: "responsible", ownSteps: [], ...change,
  };
};
const inDistrict = { tenant: { id: "t2", name: "Bezirk Nord" } };
const ownStep = (id: string, title: string, dueDate?: string): TaskStep => ({ id, title, dueDate, done: false, canCheck: true });
const step = (title: string, change: Partial<MyProcessStep> = {}): MyProcessStep => ({
  id: title, tenant: { id: "t1", name: "TTV" }, runId: "r1", runTitle: "Sommerausflug", title, claimed: false, department: "events", ...change,
});

type Data = { tasks?: MyTask[]; steps?: MyProcessStep[]; tenants?: Tenant[] };

function open(page: string, { tasks = [], steps = [], tenants = [ttv, district] }: Data) {
  const me: Me = { user: { id: eva.id, displayName: eva.displayName, version: 1, username: "eva@example.org", operator: false, mustChangePassword: false }, tenants };
  const answer = async (request: Request, path: string): Promise<unknown> => {
    if (request.method === "PUT" && path.endsWith("/status")) {
      const { status } = (await request.clone().json()) as UpdateTaskStatusRequest;
      const id = decodeURIComponent(path.split("/")[5]!);
      tasks = tasks.map((t) => (t.id === id ? { ...t, status, task: { ...t.task, status, version: t.task.version + 1 } } : t));
      return { task: tasks.find((t) => t.id === id)!.task, comments: [], steps: [] };
    }
    const bodies: Record<string, unknown> = { "/api/auth/me": me, "/api/my-tasks": tasks, "/api/my-process-steps": steps };
    return bodies[path] ?? (path.endsWith("/areas") ? [area] : []);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => new Response(JSON.stringify(await answer(request, new URL(request.url).pathname)), { status: 200, headers: { "Content-Type": "application/json" } })),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [page] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
}

const requests = (method: string) => vi.mocked(fetch).mock.calls.map(([input]) => input as Request).filter((r) => r.method === method);
const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name} \\d+$`) });
const titlesIn = (name: string) => within(column(name)).queryAllByRole("link").map((l) => l.textContent);
const card = async (title: string) => (await screen.findByRole("link", { name: title })).closest("li")!;

// The board has columns side by side in wide windows only.
beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} })));
beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("own work across all clubs", () => {
  it("shows cards of every club by name, own steps as open and nothing private", async () => {
    open("/meine-aufgaben", {
      tasks: [
        own("Halle"),
        own("Kreistag", inDistrict, { status: "in_progress" }),
        own("Turnier", { role: "step", ownSteps: [ownStep("s1", "Netz holen", dayFromToday(2))], nextDue: dayFromToday(2) }, { status: "waiting", waitingFor: "Gemeinde" }),
        own("Geheim", { private: true, tenant: { id: "p", name: "Privat" } }),
      ],
      steps: [step("Bus buchen")],
    });
    expect(await card("Halle")).toHaveTextContent("TTV");
    expect(await card("Kreistag")).toHaveTextContent("Bezirk Nord");
    expect(titlesIn("Offen")).toEqual(["Turnier", "Halle", "Bus buchen"]);
    expect(titlesIn("In Arbeit")).toEqual(["Kreistag"]);
    expect(screen.queryByText("Geheim")).not.toBeInTheDocument();

    const turnier = await card("Turnier");
    expect(within(turnier).queryByRole("button", { name: /verschieben/ })).not.toBeInTheDocument();
    expect(turnier).toHaveAttribute("draggable", "false");
    const bus = await card("Bus buchen");
    expect(bus).toHaveAttribute("draggable", "false");
    expect(bus).toHaveTextContent("Sommerausflug");
    expect(within(bus).getByRole("link")).toHaveAttribute("href", "/vereine/t1/prozesse/r1");

    fireEvent.click(within(turnier).getByRole("checkbox", { name: "Netz holen" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(new URL(requests("PUT")[0]!.url).pathname).toBe("/api/tenants/t1/tasks/Turnier/steps/s1");
    expect(await requests("PUT")[0]!.json()).toMatchObject({ version: 3, done: true });
  });

  it("moves a card in the club it belongs to", async () => {
    open("/meine-aufgaben", { tasks: [own("Kreistag", inDistrict)] });
    await card("Kreistag");
    fireEvent.click(screen.getByRole("button", { name: "„Kreistag“ verschieben" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Verschieben nach In Arbeit" }));
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Kreistag"]));
    expect(new URL(requests("PUT")[0]!.url).pathname).toBe("/api/tenants/t2/tasks/Kreistag/status");
  });

  const heimspiel = (id: string) => ({ labels: [{ id, name: "Heimspiel" }] });
  const twoClubs = [own("Halle", {}, heimspiel("l1")), own("Kreistag", inDistrict, heimspiel("l2"))];

  it("filters by the club in the address and ignores one that was left", async () => {
    open("/meine-aufgaben?verein=t2", { tasks: twoClubs, steps: [step("Bus buchen")] });
    await screen.findByRole("link", { name: "Kreistag" });
    expect(titlesIn("Offen")).toEqual(["Kreistag"]);
  });

  it("ignores a club in the address that was left", async () => {
    open("/meine-aufgaben?verein=gone", { tasks: twoClubs });
    await screen.findByRole("link", { name: "Kreistag" });
    expect(titlesIn("Offen")).toEqual(["Halle", "Kreistag"]);
  });

  it("names the club of every label in the filter", async () => {
    const router = open("/meine-aufgaben", { tasks: twoClubs });
    await screen.findByRole("link", { name: "Halle" });
    fireEvent.mouseDown(screen.getByRole("combobox", { name: /Label/ }));
    expect(screen.getByRole("option", { name: "Heimspiel · TTV" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Heimspiel · Bezirk Nord" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ label: ["l2"] }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Halle" })).not.toBeInTheDocument());
  });

  it("asks for the club of a new task only if there are several", async () => {
    open("/meine-aufgaben", {});
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Bezirk Nord" }));
    expect(await screen.findByRole("dialog", { name: /Aufgabe anlegen/ })).toBeInTheDocument();
    await waitFor(() => expect(requests("GET").map((r) => new URL(r.url).pathname)).toContain("/api/tenants/t2/areas"));
  });

  it("opens the form at once with one club", async () => {
    open("/meine-aufgaben", { tenants: [ttv, club("t2", "Bezirk Nord", { grants: [granted("events", "tasks.read")] })] });
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe" }));
    expect(await screen.findByRole("dialog", { name: /Aufgabe anlegen/ })).toBeInTheDocument();
  });

  it("offers no new task without the permission", async () => {
    open("/meine-aufgaben", { tenants: [club("t1", "TTV", { grants: [granted("events", "tasks.read")] })] });
    expect(await screen.findByRole("heading", { name: "Meine Vereinsaufgaben" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aufgabe" })).not.toBeInTheDocument();
  });

  it("is in the menu only if a club shows tasks or processes", async () => {
    open("/", { tenants: [club("t1", "TTV", { appFunctions: [] })] });
    await screen.findByRole("navigation", { name: "Hauptnavigation" });
    expect(screen.queryByRole("link", { name: "Meine Vereinsaufgaben" })).not.toBeInTheDocument();
  });

  it("is in the menu with processes alone", async () => {
    open("/", { tenants: [club("t1", "TTV", { appFunctions: ["processes"] })] });
    expect(await screen.findByRole("link", { name: "Meine Vereinsaufgaben" })).toHaveAttribute("href", "/meine-aufgaben");
  });
});

describe("own tasks on the overview of a club", () => {
  it("lists tasks, own steps and process steps of the club by due date", async () => {
    open("/vereine/t1/uebersicht", {
      tasks: [
        own("Halle", {}, { dueDate: "2027-03-01" }),
        own("Netze"),
        own("Turnier", { role: "step", ownSteps: [ownStep("s1", "Bälle holen", "2027-01-15")], nextDue: "2027-01-15" }),
        own("Kreistag", inDistrict),
      ],
      steps: [step("Bus buchen", { dueDate: "2027-02-01", claimed: true }), step("Anderswo", { tenant: { id: "t2", name: "Bezirk Nord" } })],
    });
    expect(await screen.findByRole("link", { name: /Netze/ })).toBeInTheDocument();
    const list = within(await screen.findByRole("main"));
    const hrefs = list.getAllByRole("link").map((l) => l.getAttribute("href")).filter((href) => /(aufgaben|prozesse)\//.test(href!));
    expect(hrefs).toEqual(["/vereine/t1/aufgaben/Turnier", "/vereine/t1/prozesse/r1", "/vereine/t1/aufgaben/Halle", "/vereine/t1/aufgaben/Netze"]);
    expect(list.getByRole("link", { name: /Turnier.*Dein Teilschritt: Bälle holen/ })).toBeInTheDocument();
    expect(list.getByRole("link", { name: /Bus buchen.*Sommerausflug.*von dir übernommen/ })).toBeInTheDocument();
    expect(list.getByRole("link", { name: "Öffnen" })).toHaveAttribute("href", "/meine-aufgaben?verein=t1");
  });

  it("says so when there is nothing to do", async () => {
    open("/vereine/t1/uebersicht", {});
    expect(await screen.findByText("Für dich ist gerade nichts zu tun.")).toBeInTheDocument();
  });

  it("leads to the own page even without the tasks app function", async () => {
    open("/vereine/t1/uebersicht", { tenants: [club("t1", "TTV", { appFunctions: ["processes"] })], steps: [step("Bus buchen")] });
    expect(await screen.findByRole("link", { name: /Bus buchen/ })).toHaveAttribute("href", "/vereine/t1/prozesse/r1");
    expect(screen.getByRole("link", { name: "Öffnen" })).toHaveAttribute("href", "/meine-aufgaben?verein=t1");
  });
});
