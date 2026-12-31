import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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

type Data = {
  tasks?: MyTask[];
  steps?: MyProcessStep[];
  tenants?: Tenant[];
  areas?: Area[];
  /** The areas of this club cannot be loaded. */
  withoutAreas?: string;
  /** Every change is answered with a conflict. */
  conflict?: boolean;
  /** The list is answered once, a reload never arrives. */
  noReload?: boolean;
};

function open(page: string, { tasks = [], steps = [], tenants = [ttv, district], areas = [area], withoutAreas, conflict, noReload }: Data) {
  let listed = 0;
  const me: Me = { user: { id: eva.id, displayName: eva.displayName, version: 1, username: "eva@example.org", operator: false, mustChangePassword: false }, tenants };
  const answer = async (request: Request, path: string): Promise<unknown> => {
    if (noReload && path === "/api/my-tasks" && listed++ > 0) {
      return new Promise(() => {});
    }
    if (request.method === "PUT" && path.includes("/steps/")) {
      const [taskId, stepId] = [path.split("/")[5], path.split("/")[7]];
      const ticked = tasks.find((t) => t.id === taskId)!;
      return { task: { ...ticked.task, version: ticked.task.version + 1 }, comments: [], steps: ticked.ownSteps.map((s) => ({ ...s, done: s.id === stepId })) };
    }
    if (request.method === "PUT" && path.endsWith("/status")) {
      const { status } = (await request.clone().json()) as UpdateTaskStatusRequest;
      const id = decodeURIComponent(path.split("/")[5]!);
      tasks = tasks.map((t) => (t.id === id ? { ...t, status, task: { ...t.task, status, version: t.task.version + 1 } } : t));
      return { task: tasks.find((t) => t.id === id)!.task, comments: [], steps: [] };
    }
    const bodies: Record<string, unknown> = { "/api/auth/me": me, "/api/my-tasks": tasks, "/api/my-process-steps": steps };
    if (path.endsWith("/task-columns")) {
      return ["done", "open", "idea", "in_progress", "waiting"].map((status) => ({ status, version: 1, name: `Eigen ${status}` }));
    }
    return bodies[path] ?? (path.endsWith("/areas") ? areas : []);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const failed = (conflict && request.method === "PUT") || (withoutAreas && request.url.endsWith(`/${withoutAreas}/areas`));
      const body = failed ? { code: "outdated", message: `Inzwischen geändert (${new URL(request.url).pathname.split("/").at(-1)}).` } : await answer(request, new URL(request.url).pathname);
      return new Response(JSON.stringify(body), { status: failed ? 409 : 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [page] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return Object.assign(router, { queryClient });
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

  it("stays sorted by due date and takes cards only as a whole column", async () => {
    open("/meine-aufgaben", { tasks: [own("Halle", {}, { dueDate: dayFromToday(5) }), own("Netze", {}, { dueDate: dayFromToday(2) }), own("Fest", {}, { status: "in_progress" })] });
    const dataTransfer = { setData: () => {}, setDragImage: () => {} };
    const source = await card("Halle");
    expect(titlesIn("Offen")).toEqual(["Netze", "Halle"]);
    fireEvent.dragStart(source, { dataTransfer });
    expect(fireEvent.dragOver(column("Offen"), { dataTransfer })).toBe(true);
    expect(fireEvent.dragOver(column("In Arbeit"), { dataTransfer })).toBe(false);
    expect(column("In Arbeit").querySelectorAll("li")).toHaveLength(1);
    fireEvent.drop(column("In Arbeit"), { dataTransfer });
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(await requests("PUT")[0]!.json()).toEqual({ status: "in_progress", version: 3 });
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Halle", "Fest"]));
    fireEvent.click(screen.getByRole("button", { name: "„Netze“ verschieben" }));
    expect(screen.queryByRole("menuitem", { name: "Nach oben" })).not.toBeInTheDocument();
  });

  it("keeps the standard names and order of the columns, which nobody can change here", async () => {
    open("/meine-aufgaben", { tenants: [club("t1", "TTV", { admin: true }), district], tasks: [own("Halle")] });
    await card("Halle");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).filter((t) => /\d$/.test(t))).toEqual(["Idee 0", "Offen 1", "In Arbeit 0", "Wartet auf 0", "Erledigt 0"]);
    expect(screen.queryByRole("button", { name: /^Spalte|^Offen$/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "„Halle“ verschieben" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Idee", "In Arbeit", "Wartet auf", "Erledigt"].map((n) => `Verschieben nach ${n}`).concat("Verwerfen"));
  });

  const heimspiel = (id: string) => ({ labels: [{ id, name: "Heimspiel" }] });
  const twoClubs = [own("Halle", {}, heimspiel("l1")), own("Kreistag", inDistrict, heimspiel("l2"))];

  it("filters by the club in the address", async () => {
    open("/meine-aufgaben?verein=t2", { tasks: twoClubs, steps: [step("Bus buchen")] });
    await screen.findByRole("link", { name: "Kreistag" });
    expect(titlesIn("Offen")).toEqual(["Kreistag"]);
  });

  it("ignores a club in the address that was left", async () => {
    open("/meine-aufgaben?verein=gone", { tasks: twoClubs });
    await screen.findByRole("link", { name: "Kreistag" });
    expect(titlesIn("Offen")).toEqual(["Halle", "Kreistag"]);
  });

  it("ignores an unknown label in the address", async () => {
    open("/meine-aufgaben?label=weg", { tasks: twoClubs });
    await screen.findByRole("link", { name: "Kreistag" });
    expect(titlesIn("Offen")).toEqual(["Halle", "Kreistag"]);
  });

  const late = dayFromToday(-3);
  const withSteps = [
    own("Halle", {}, { dueDate: dayFromToday(5) }),
    own("Turnier", { ownSteps: [ownStep("s1", "Netz holen", late)], nextDue: late }),
    own("Fest", { role: "deputy", ownSteps: [ownStep("s2", "Zelt holen", dayFromToday(1))], dueDate: dayFromToday(9), nextDue: dayFromToday(1) }, { dueDate: dayFromToday(9) }),
  ];

  it("sorts and filters by the next step and says where the date comes from", async () => {
    open("/meine-aufgaben", { tasks: withSteps });
    const turnier = await card("Turnier");
    expect(titlesIn("Offen")).toEqual(["Turnier", "Fest", "Halle"]);
    expect(turnier).toHaveTextContent("Teilschritt: seit 3 Tagen überfällig");
    expect(within(turnier).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(turnier).not.toHaveTextContent("Vertretung");
    const fest = await card("Fest");
    expect(fest).toHaveTextContent("Teilschritt: morgen fällig");
    expect(within(fest).getByText("Vertretung")).toBeVisible();
    expect(within(fest).getByRole("checkbox", { name: "Zelt holen" })).toBeInTheDocument();
    expect(await card("Halle")).not.toHaveTextContent("Teilschritt");
  });

  it("finds an overdue step of a task without a date", async () => {
    open("/meine-aufgaben?frist=overdue", { tasks: withSteps });
    await screen.findByRole("link", { name: "Turnier" });
    expect(titlesIn("Offen")).toEqual(["Turnier"]);
  });

  it("takes over the answer to a tick, so that a move right after it fits", async () => {
    open("/meine-aufgaben", { tasks: [own("Fest", { role: "deputy", ownSteps: [ownStep("s2", "Zelt holen")] })], noReload: true });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Zelt holen" }));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Zelt holen" })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "„Fest“ verschieben" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Verschieben nach In Arbeit" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    expect(await requests("PUT")[1]!.json()).toMatchObject({ version: 4 });
  });

  it("shows the date of the task to who has a step without one", async () => {
    const [soon, late] = [dayFromToday(3), dayFromToday(12)];
    open("/meine-aufgaben", {
      tasks: [
        own("Turnier", { role: "step", ownSteps: [ownStep("s1", "Kisten holen")], nextDue: soon }, { dueDate: soon }),
        own("Fest", { role: "step", ownSteps: [ownStep("s2", "Zelt holen", late)], nextDue: late }, { dueDate: soon }),
      ],
    });
    expect(await card("Turnier")).toHaveTextContent("in 3 Tagen");
    expect(await card("Fest")).not.toHaveTextContent("in 3 Tagen");
  });

  it("shows the conflict of a move and of a tick", async () => {
    open("/meine-aufgaben", { tasks: [own("Fest", { role: "deputy", ownSteps: [ownStep("s2", "Zelt holen")] })], conflict: true });
    await card("Fest");
    fireEvent.click(screen.getByRole("button", { name: "„Fest“ verschieben" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Verschieben nach In Arbeit" }));
    expect(await screen.findByText(/„Fest“ wurde nicht verschoben/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Zelt holen" }));
    expect(await screen.findByText(/Inzwischen geändert \(s2\)/)).toBeInTheDocument();
    expect(screen.getByText(/„Fest“ wurde nicht verschoben/)).toBeInTheDocument();
  });

  it("takes tasks and process steps only from the clubs that have them", async () => {
    open("/meine-aufgaben", {
      tenants: [club("t1", "TTV", { appFunctions: ["processes"] }), club("t2", "Bezirk Nord", { appFunctions: ["tasks"] })],
      tasks: [own("Halle"), own("Kreistag", inDistrict)],
      steps: [step("Bus buchen"), step("Anderswo", { tenant: { id: "t2", name: "Bezirk Nord" } })],
    });
    await screen.findByRole("link", { name: "Kreistag" });
    await screen.findByRole("link", { name: "Bus buchen" });
    expect(titlesIn("Offen")).toEqual(["Kreistag", "Bus buchen"]);
  });

  it("leaves the name of the only club off the cards", async () => {
    open("/meine-aufgaben", { tenants: [ttv], tasks: [own("Halle")], steps: [step("Bus buchen")] });
    expect(await card("Halle")).not.toHaveTextContent("TTV");
    expect(await card("Bus buchen")).not.toHaveTextContent("TTV");
  });

  it("offers no new task without an active area", async () => {
    open("/meine-aufgaben", { areas: [{ ...area, active: false }] });
    await waitFor(() => expect(requests("GET").map((r) => new URL(r.url).pathname)).toContain("/api/tenants/t2/areas"));
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Aufgabe" })).not.toBeInTheDocument();
  });

  it("says why a club is missing for new tasks", async () => {
    open("/meine-aufgaben", { withoutAreas: "t2" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Inzwischen geändert (areas).");
    fireEvent.click(screen.getByRole("button", { name: "Aufgabe" }));
    expect(await screen.findByRole("dialog", { name: /Aufgabe anlegen/ })).toBeInTheDocument();
  });

  it("keeps a new task when its club loses the last active area meanwhile", async () => {
    const areas = [area];
    const { queryClient } = open("/meine-aufgaben", { tenants: [ttv], areas });
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe" }));
    fireEvent.change(await screen.findByLabelText(/Was ist zu tun/), { target: { value: "Turnier" } });
    areas.pop();
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Aufgabe", hidden: true })).not.toBeInTheDocument());
    expect(screen.getByLabelText(/Was ist zu tun/)).toHaveValue("Turnier");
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
        own("Turnier", { role: "step", ownSteps: [ownStep("s0", "Pokale", "2027-04-01"), ownStep("s1", "Bälle holen", "2027-01-15")], nextDue: "2027-01-15" }),
        own("Kreistag", inDistrict),
      ],
      steps: [step("Bus buchen", { dueDate: "2027-02-01", claimed: true }), step("Anderswo", { tenant: { id: "t2", name: "Bezirk Nord" } })],
    });
    expect(await screen.findByRole("link", { name: /Netze/ })).toBeInTheDocument();
    const list = within(await screen.findByRole("main"));
    const hrefs = list.getAllByRole("link").map((l) => l.getAttribute("href")).filter((href) => /karte=|prozesse\//.test(href!));
    expect(hrefs).toEqual(["/vereine/t1/uebersicht?karte=t1.Turnier", "/vereine/t1/prozesse/r1", "/vereine/t1/uebersicht?karte=t1.Halle", "/vereine/t1/uebersicht?karte=t1.Netze"]);
    expect(list.getByRole("link", { name: /Turnier.*Deine Teilschritte: Bälle holen, Pokale/ })).toBeInTheDocument();
    expect(list.getByRole("link", { name: /Bus buchen.*Sommerausflug.*von dir übernommen/ })).toBeInTheDocument();
    expect(list.getByRole("link", { name: "Öffnen" })).toHaveAttribute("href", "/meine-aufgaben?verein=t1");
  });

  it("names the deputy and a date that comes from a step", async () => {
    const soon = dayFromToday(1);
    open("/vereine/t1/uebersicht", {
      tasks: [
        own("Halle", {}, { dueDate: dayFromToday(5) }),
        own("Turnier", { ownSteps: [ownStep("s1", "Netz holen", soon)], nextDue: soon }),
        own("Fest", { role: "deputy" }),
      ],
    });
    expect(await screen.findByRole("link", { name: /Turnier.*morgen fällig.*Teilschritt „Netz holen“/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Fest.*Vertretung$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Halle/ })).not.toHaveAccessibleName(/Teilschritt|Vertretung/);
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
