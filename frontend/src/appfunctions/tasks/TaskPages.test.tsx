import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, Task, TaskDetail, TaskLabel, TaskStep, Tenant } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { getTaskQueryKey, listTasksQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { dayFromToday } from "../../shared/calendarDay";
import { granted } from "../../test-grants";

const ada = { id: 1, displayName: "Ada" };
const zoe = { id: 2, displayName: "Zoe" };
const jugend = { id: 1, name: "Jugend", active: true };
const task: Task = {
  id: "a1", version: 3, title: "Halle buchen", area: jugend, responsible: { ...ada, hasAccess: true }, priority: "normal", status: "open",
  dueDate: dayFromToday(-2), nextStep: "Anrufen", stepsDone: 1, stepsTotal: 2, comments: 0, canEdit: true, officeInCharge: false, labels: [],
};
const detail: TaskDetail = {
  task, description: "Für das Turnier.", createdBy: ada, createdAt: "2026-12-01T10:00:00Z", comments: [],
  steps: [
    { id: "s1", title: "Termin klären", done: true, doneAt: "2026-12-02T10:00:00Z", doneBy: ada, canCheck: true },
    { id: "s2", title: "Anrufen", done: false, canCheck: true },
  ],
};

type Options = { tasks?: Task[]; single?: TaskDetail; access?: Partial<Tenant>; labels?: TaskLabel[]; failing?: Record<string, { status: number; code: string }> };

function open(at: string, { tasks = [task], single = detail, access = {}, labels = [], failing = {} }: Options = {}) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth", "tasks.read", "tasks.create")], appFunctions: ["tasks"], ...access };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname.replace("/api/tenants/t1", "");
      const bodies: Record<string, unknown> = {
        "/api/auth/me": me,
        "/areas": [{ ...jugend, version: 1 }, { id: 2, version: 1, name: "Senioren", active: true }],
        "/areas/1/offices": [
          { id: 7, version: 1, areaId: 1, name: "Jugendwart", holder: zoe, deputy: { id: 3, displayName: "Max" } },
          { id: 8, version: 1, areaId: 1, name: "Kasse" },
        ],
        "/task-assignees": [ada, zoe],
        "/task-labels": labels,
        "/tasks": input.method === "GET" ? tasks : single,
      };
      const failure = failing[`${input.method} ${path}`];
      const body = failure ? { code: failure.code, message: "Das ging nicht." } : (bodies[path] ?? (path.startsWith("/tasks/") ? single : []));
      return Promise.resolve(new Response(JSON.stringify(body), { status: failure?.status ?? 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [at] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return Object.assign(router, { queryClient });
}

const requests = (method: string) => vi.mocked(fetch).mock.calls.map(([input]) => input as Request).filter((r) => r.method === method);
const sent = async (method: string) => requests(method).at(-1)?.clone().json();
const main = async () => within(await screen.findByRole("main"));
const choose = (label: RegExp | string, option: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: option }));
};

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("task lists", () => {
  it("marks overdue tasks in words", async () => {
    open("/vereine/t1/aufgaben?ansicht=liste");
    const row = await (await main()).findByRole("link", { name: /Halle buchen/ });
    expect(row).toHaveTextContent("seit 2 Tagen überfällig");
    expect(row).toHaveTextContent("1 von 2 Teilschritten");
    expect(row).toHaveAttribute("href", "/vereine/t1/aufgaben/a1");
  });

  it("moves old links to the list and keeps their filters", async () => {
    const router = open("/vereine/t1/aufgaben/alle?status=done", { tasks: [{ ...task, title: "Fertig", status: "done" }] });
    expect(await (await main()).findByRole("link", { name: /Fertig/ })).toBeInTheDocument();
    expect(router.state.location.href).toBe("/vereine/t1/aufgaben?ansicht=liste&status=done");
  });

  it("keeps filters in the address and loads finished tasks only when needed", async () => {
    const router = open("/vereine/t1/aufgaben?ansicht=liste", { tasks: [task, { ...task, id: "a2", title: "Fertig", status: "done" }] });
    await (await main()).findByRole("link", { name: /Halle buchen/ });
    expect(requests("GET").some((r) => r.url.includes("includeClosed=true"))).toBe(false);
    choose("Status", "Erledigt");
    expect(await (await main()).findByRole("link", { name: /Fertig/ })).toBeInTheDocument();
    expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument();
    expect(router.state.location.search).toEqual({ ansicht: "liste", status: "done" });
    expect(requests("GET").some((r) => r.url.includes("includeClosed=true"))).toBe(true);
  });

  it("hides loaded tasks as soon as access is refused", async () => {
    const failing: Options["failing"] = {};
    const { queryClient } = open("/vereine/t1/aufgaben?ansicht=liste", { failing });
    await (await main()).findByRole("link", { name: /Halle buchen/ });
    failing["GET /tasks"] = { status: 404, code: "not_found" };
    await queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId: "t1" } }) });
    await waitFor(() => expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument());
  });

  it("names the deputy when nobody is responsible", async () => {
    open("/vereine/t1/aufgaben?ansicht=liste", { tasks: [{ ...task, responsible: undefined, deputy: { ...ada, hasAccess: true } }] });
    expect(await (await main()).findByRole("link", { name: /Halle buchen/ })).toHaveTextContent("Ada (Vertretung)");
  });

  it("offers creating only with the permission for it", async () => {
    open("/vereine/t1/aufgaben?ansicht=liste", { access: { grants: [granted("youth", "tasks.read")] } });
    expect(await screen.findByText(task.title)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aufgabe" })).not.toBeInTheDocument();
  });

  it("offers creating to who manages all tasks", async () => {
    open("/vereine/t1/aufgaben?ansicht=liste", { access: { grants: [granted("youth", "tasks.manage")] } });
    expect(await screen.findByRole("button", { name: "Aufgabe" })).toBeInTheDocument();
  });

  it("is not reachable without a permission to read tasks", async () => {
    const router = open("/vereine/t1/aufgaben?ansicht=liste", { access: { grants: [granted("youth", "tasks.create")] } });
    await waitFor(() => expect(router.state.location.pathname).not.toContain("aufgaben"));
  });

  it("is not reachable while the app function is off", async () => {
    const router = open("/vereine/t1/aufgaben", { access: { appFunctions: [] } });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(screen.queryByRole("link", { name: "Aufgaben" })).not.toBeInTheDocument();
  });
});

describe("TaskDialog", () => {
  const jugendwart = { id: 7, name: "Jugendwart" };
  const officeTask: Task = { ...task, office: jugendwart, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: { id: 3, displayName: "Max", hasAccess: false } };
  const mixedTask: Task = { ...task, office: jugendwart, deputy: { ...zoe, hasAccess: true } };
  const openNew = async () => {
    const router = open("/vereine/t1/aufgaben", { tasks: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe" }));
    fireEvent.change(screen.getByLabelText(/Was ist zu tun/), { target: { value: "Turnier" } });
    choose(/Bereich/, "Jugend");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Zuständig" })).toHaveTextContent("Ada"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Anlegen" })).toBeEnabled());
    return router;
  };
  const openEdit = async (single: Task) => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, task: single } });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Speichern" })).toBeEnabled());
  };
  const save = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    const { officeId, responsibleId, deputyId } = await sent("PUT");
    return { officeId, responsibleId, deputyId };
  };

  it("sends only the office when an office is chosen", async () => {
    const router = await openNew();
    choose("Zuständig", "Jugendwart");
    expect(screen.queryByRole("combobox", { name: "Vertretung" })).not.toBeInTheDocument();
    expect(screen.getByText(/Ohne Zugang zum Bereich: Max/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/vereine/t1/aufgaben/a1"));
    expect(await sent("POST")).toEqual({ title: "Turnier", description: "", areaId: 1, officeId: 7, priority: "normal", labelIds: [] });
  });

  it("sends no office when a person is chosen", async () => {
    await openNew();
    choose("Zuständig", "Zoe");
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await waitFor(async () => expect(await sent("POST")).toEqual({ title: "Turnier", description: "", areaId: 1, responsibleId: 2, priority: "normal", labelIds: [] }));
  });

  it("does not pin the office's people, but keeps a deputy the office cannot replace", async () => {
    // The office of the mock has a deputy, so nothing but the office is sent.
    await openEdit(officeTask);
    expect(screen.getByRole("combobox", { name: "Zuständig" })).toHaveTextContent("Jugendwart");
    expect(await save()).toEqual({ officeId: 7 });
  });

  it("keeps a stored deputy of an office task whose office has none", async () => {
    await openEdit({ ...officeTask, office: { id: 8, name: "Kasse" } });
    expect(await save()).toEqual({ officeId: 8, deputyId: 3 });
  });

  it("does not take over the office's people when switching to a person", async () => {
    await openEdit(officeTask);
    choose("Zuständig", "Ada");
    expect(screen.getByRole("combobox", { name: "Vertretung" })).toHaveTextContent("niemand");
    expect(await save()).toEqual({ responsibleId: 1 });
  });

  it("points out a person who counts before the office and leaves both unchanged", async () => {
    await openEdit(mixedTask);
    expect(screen.getByRole("combobox", { name: "Zuständig" })).toHaveTextContent("Ada");
    expect(screen.getByText("Zuständig ist Ada, nicht das Amt. Bei einem Amtswechsel bleibt die Aufgabe bei Ada.")).toBeInTheDocument();
    expect(await save()).toEqual({ officeId: 7, responsibleId: 1, deputyId: 2 });
  });

  it("switches a task with both over to the office", async () => {
    await openEdit(mixedTask);
    fireEvent.click(screen.getByRole("button", { name: "Auf das Amt umstellen" }));
    expect(screen.queryByText(/nicht das Amt/)).not.toBeInTheDocument();
    expect(await save()).toEqual({ officeId: 7 });
  });

  it("refuses the same person as deputy", async () => {
    await openEdit(task);
    choose("Vertretung", "Ada");
    expect(screen.getByText(/eine andere Person/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speichern" })).toBeDisabled();
  });

  it("sends the version the form started with, even after a refetch", async () => {
    const single = { ...detail };
    const { queryClient } = open("/vereine/t1/aufgaben/a1", { single });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    Object.assign(single, { description: "Von Zoe geändert.", task: { ...task, version: 4 } });
    await queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId: "t1", taskId: "a1" } }) });
    const save = screen.getByRole("button", { name: "Speichern" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(async () => expect(await sent("PUT")).toMatchObject({ version: 3, description: "Für das Turnier." }));
  });

  it("offers someone without access only where they already are", async () => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, task: { ...task, deputy: { id: 3, displayName: "Max", hasAccess: false } } } });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Vertretung" })).toHaveTextContent("Max (kein Zugang mehr)"));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Zuständig" }));
    expect(screen.getByRole("option", { name: "Zoe" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Max/ })).not.toBeInTheDocument();
  });

  it("keeps the input and shows the saved state after a conflict", async () => {
    open("/vereine/t1/aufgaben/a1", { failing: { "PUT /tasks/a1": { status: 409, code: "outdated" } } });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    fireEvent.change(screen.getByLabelText(/Was ist zu tun/), { target: { value: "Neu" } });
    const save = screen.getByRole("button", { name: "Speichern" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(await screen.findByRole("button", { name: "Trotzdem speichern" })).toBeInTheDocument();
    expect(screen.getByText("Titel: Halle buchen")).toBeInTheDocument();
    expect(screen.getByLabelText(/Was ist zu tun/)).toHaveValue("Neu");
  });
});

describe("TaskPage", () => {
  it("highlights the next step and ticks it off", async () => {
    open("/vereine/t1/aufgaben/a1");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Anrufen.*Als Nächstes/ }));
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, title: "Anrufen", done: true }));
    expect(requests("PUT")[0]!.url).toContain("/tasks/a1/steps/s2");
  });

  it("moves steps", async () => {
    open("/vereine/t1/aufgaben/a1");
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    fireEvent.click(screen.getByRole("button", { name: "Teilschritt 2 nach oben" }));
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, stepIds: ["s2", "s1"] }));
  });

  it("keeps an unsaved step title when someone else renames the step", async () => {
    const single = { ...detail };
    const { queryClient } = open("/vereine/t1/aufgaben/a1", { single });
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    fireEvent.change(screen.getByLabelText("Teilschritt 2"), { target: { value: "Hausmeister anrufen" } });
    single.steps = [detail.steps[0]!, { ...detail.steps[1]!, title: "Mail schreiben" }];
    await queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId: "t1", taskId: "a1" } }) });
    expect(await screen.findByText(/Jetzt gespeichert: „Mail schreiben“/)).toBeInTheDocument();
    expect(screen.getByLabelText("Teilschritt 2")).toHaveValue("Hausmeister anrufen");
  });

  it("shows the saved status after a conflict in the dialog", async () => {
    open("/vereine/t1/aufgaben/a1", { failing: { "PUT /tasks/a1/status": { status: 409, code: "outdated" } } });
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe erledigt" }));
    fireEvent.click(await screen.findByRole("button", { name: "Trotzdem abschließen" }));
    expect(await screen.findByText("Status: Offen")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trotzdem speichern" })).toBeInTheDocument();
  });

  it("asks before finishing with open steps", async () => {
    open("/vereine/t1/aufgaben/a1");
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe erledigt" }));
    expect(await screen.findByText("Ein Teilschritt ist noch offen.")).toBeInTheDocument();
    expect(requests("PUT")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Trotzdem abschließen" }));
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, status: "done" }));
  });

  it("asks who owes something before waiting", async () => {
    open("/vereine/t1/aufgaben/a1");
    await screen.findByRole("button", { name: "Aufgabe erledigt" });
    choose("Status", "Wartet auf");
    const save = await screen.findByRole("button", { name: "Speichern" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Auf wen wartest du/), { target: { value: "Staffelleitung" } });
    fireEvent.click(save);
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, status: "waiting", waitingFor: "Staffelleitung" }));
  });

  it("only offers comments to people who may not edit", async () => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, task: { ...task, canEdit: false }, steps: detail.steps.map((s) => ({ ...s, canCheck: false })) } });
    expect(await screen.findByText(/Du kannst unten einen Kommentar schreiben/)).toBeInTheDocument();
    for (const name of ["Bearbeiten", "Aufgabe erledigt", "Teilschritte ändern", "Hinzufügen"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole("checkbox", { name: /Anrufen/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Dein Kommentar"), { target: { value: "Ich helfe." } });
    fireEvent.click(screen.getByRole("button", { name: "Kommentar senden" }));
    await waitFor(async () => expect(await sent("POST")).toEqual({ text: "Ich helfe." }));
    await waitFor(() => expect(screen.getByLabelText("Dein Kommentar")).toHaveValue(""));
  });

  const arrange = async (single: TaskDetail = detail) => {
    open("/vereine/t1/aufgaben/a1", { single });
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    const row = within(screen.getByLabelText("Teilschritt 2").closest("li")!);
    await row.findByRole("combobox", { name: "Zuständig" });
    return row;
  };
  const withStep = (change: Partial<TaskStep>): TaskDetail => ({ ...detail, steps: [detail.steps[0]!, { ...detail.steps[1]!, ...change }] });
  const saveStep = async (row: ReturnType<typeof within>) => {
    fireEvent.click(row.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    return sent("PUT");
  };

  it("assigns a step to an office with a due date", async () => {
    const row = await arrange();
    expect(row.getByRole("combobox", { name: "Zuständig" })).toHaveTextContent("wie die Aufgabe");
    expect(row.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument();
    fireEvent.mouseDown(row.getByRole("combobox", { name: "Zuständig" }));
    fireEvent.click(screen.getByRole("option", { name: "Jugendwart" }));
    fireEvent.change(row.getByLabelText("Fällig am"), { target: { value: "2027-01-15" } });
    expect(await saveStep(row)).toEqual({ version: 3, title: "Anrufen", done: false, assignment: { officeId: 7, dueDate: "2027-01-15" } });
  });

  it("sends the stored assignment along with a new title", async () => {
    const row = await arrange(withStep({ office: { id: 7, name: "Jugendwart" }, responsible: { ...zoe, hasAccess: true }, dueDate: "2027-01-15" }));
    fireEvent.change(row.getByLabelText("Teilschritt 2"), { target: { value: "Mailen" } });
    expect(await saveStep(row)).toEqual({ version: 3, title: "Mailen", done: false, assignment: { officeId: 7, dueDate: "2027-01-15" } });
  });

  it("clears person and date with an empty assignment", async () => {
    const row = await arrange(withStep({ responsible: { ...zoe, hasAccess: true }, dueDate: "2027-01-15" }));
    fireEvent.mouseDown(row.getByRole("combobox", { name: "Zuständig" }));
    fireEvent.click(screen.getByRole("option", { name: "wie die Aufgabe" }));
    fireEvent.change(row.getByLabelText("Fällig am"), { target: { value: "" } });
    expect(await saveStep(row)).toEqual({ version: 3, title: "Anrufen", done: false, assignment: {} });
  });

  it("keeps a stored person without access selectable", async () => {
    const row = await arrange(withStep({ responsible: { id: 3, displayName: "Max", hasAccess: false } }));
    expect(row.getByRole("combobox", { name: "Zuständig" })).toHaveTextContent("Max (kein Zugang mehr)");
    fireEvent.change(row.getByLabelText("Fällig am"), { target: { value: "2027-01-15" } });
    expect(await saveStep(row)).toMatchObject({ assignment: { responsibleId: 3, dueDate: "2027-01-15" } });
  });

  it("shows who and until when next to a step", async () => {
    open("/vereine/t1/aufgaben/a1", {
      single: {
        ...detail,
        steps: [
          { id: "s1", title: "Termin klären", done: false, canCheck: true, office: { id: 7, name: "Jugendwart" }, responsible: { ...zoe, hasAccess: true }, dueDate: dayFromToday(1) },
          { id: "s2", title: "Anrufen", done: false, canCheck: true, responsible: { id: 3, displayName: "Max", hasAccess: false } },
        ],
      },
    });
    const first = (await screen.findByRole("checkbox", { name: /Termin klären/ })).closest("li");
    expect(first).toHaveTextContent("Jugendwart · Zoe");
    expect(first).toHaveTextContent("morgen fällig");
    expect(screen.getByRole("checkbox", { name: /Anrufen/ }).closest("li")).toHaveTextContent("Max (kein Zugang)");
  });

  it("lets someone tick off only their own step", async () => {
    open("/vereine/t1/aufgaben/a1", {
      single: { ...detail, task: { ...task, canEdit: false }, steps: [{ ...detail.steps[0]!, canCheck: false }, detail.steps[1]!] },
    });
    const own = await screen.findByRole("checkbox", { name: /Anrufen/ });
    expect(screen.getByRole("checkbox", { name: /Termin klären/ })).toBeDisabled();
    expect(own).toBeEnabled();
    fireEvent.click(own);
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, title: "Anrufen", done: true }));
  });

  it("offers finishing the task once all steps are done", async () => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, steps: [detail.steps[0]!] } });
    expect(await screen.findByText("Alle Teilschritte sind erledigt.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aufgabe abschließen" }));
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, status: "done" }));
    expect(requests("PUT")[0]!.url).toContain("/tasks/a1/status");
  });

  it.each<[string, Partial<Task>, number]>([
    ["a step is open", {}, 2],
    ["the task is closed", { status: "done" }, 1],
    ["the task may not be edited", { canEdit: false }, 1],
  ])("does not offer finishing while %s", async (_, change, count) => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, task: { ...task, ...change }, steps: detail.steps.slice(0, count) } });
    await screen.findByRole("checkbox", { name: /Termin klären/ });
    expect(screen.queryByRole("button", { name: "Aufgabe abschließen" })).not.toBeInTheDocument();
  });
});

describe("labels", () => {
  const labels: TaskLabel[] = [
    { id: "l1", version: 1, name: "Turnier" },
    { id: "l2", version: 1, name: "Halle" },
    { id: "l3", version: 1, name: "Presse" },
  ];
  const [turnier, halle] = labels as [TaskLabel, TaskLabel];
  const both = { ...task, id: "a2", title: "Beide", labels: [halle, turnier] };
  const one = { ...task, id: "a3", title: "Nur Turnier", labels: [turnier] };

  it("shows only tasks that carry all chosen labels", async () => {
    const router = open("/vereine/t1/aufgaben?ansicht=liste", { tasks: [both, one], labels });
    await (await main()).findByRole("link", { name: /Nur Turnier/ });
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Label" }));
    fireEvent.click(screen.getByRole("option", { name: "Turnier" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ ansicht: "liste", label: ["l1"] }));
    fireEvent.click(screen.getByRole("option", { name: "Halle" }));
    await waitFor(() => expect(screen.queryByText("Nur Turnier")).not.toBeInTheDocument());
    expect(screen.getByText("Beide")).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ ansicht: "liste", label: ["l1", "l2"] });
  });

  it.each(["label=gone", "label=42", 'label=["gone",7]'])("ignores %s in the address", async (search) => {
    open(`/vereine/t1/aufgaben?ansicht=liste&${search}`, { tasks: [both, one], labels });
    expect(await (await main()).findByRole("link", { name: /Nur Turnier/ })).toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: "Label" })).toHaveTextContent("Jedes Label");
    expect(screen.getByRole("link", { name: /Beide/ })).toBeInTheDocument();
  });

  it("keeps the address while the labels cannot be loaded", async () => {
    const router = open("/vereine/t1/aufgaben?ansicht=liste&label=l2", { tasks: [both, one], failing: { "GET /task-labels": { status: 500, code: "internal" } } });
    expect(await (await main()).findByRole("link", { name: /Nur Turnier/ })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ ansicht: "liste", label: ["l2"] });
    expect(screen.getByText("Das ging nicht.")).toBeInTheDocument();
  });

  it("names three labels in a row and counts the rest", async () => {
    const many = { ...task, labels: [...labels, { id: "l4", name: "Verein" }, { id: "l5", name: "Zelt" }] };
    open("/vereine/t1/aufgaben?ansicht=liste", { tasks: [many] });
    const row = await (await main()).findByRole("link", { name: /Halle buchen/ });
    expect(row).toHaveTextContent("Presse");
    expect(within(row).getByText("+2")).toHaveAttribute("aria-hidden", "true");
    expect(row).toHaveTextContent("2 weitere Labels: Verein, Zelt");
  });

  it("chooses labels in the form and sends their ids", async () => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, task: { ...task, labels: [turnier] } }, labels });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Labels" }));
    fireEvent.click(screen.getByRole("option", { name: "Presse" }));
    const save = screen.getByRole("button", { name: "Speichern" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(async () => expect(await sent("PUT")).toMatchObject({ labelIds: ["l1", "l3"] }));
  });

  it("leaves the labels alone when the list cannot be loaded", async () => {
    open("/vereine/t1/aufgaben/a1", { failing: { "GET /task-labels": { status: 500, code: "internal" } } });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    const save = screen.getByRole("button", { name: "Speichern" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(await sent("PUT")).not.toHaveProperty("labelIds");
  });

  it.each([
    ["the labels of the reloaded task for an untouched field", false, ["l1"]],
    ["the choice without the merged label for a changed field", true, ["l3"]],
  ])("sends %s after a conflict", async (_, touch, labelIds) => {
    const merged = { id: "l4", version: 1, name: "Turniere" };
    const stored = [...labels, merged];
    const single = { ...detail, task: { ...task, labels: [merged] } };
    const failing: Options["failing"] = { "PUT /tasks/a1": { status: 409, code: "outdated" } };
    open("/vereine/t1/aufgaben/a1", { single, labels: stored, failing });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    const field = await screen.findByRole("combobox", { name: "Labels" });
    if (touch) {
      fireEvent.mouseDown(field);
      fireEvent.click(screen.getByRole("option", { name: "Presse" }));
      fireEvent.keyDown(field, { key: "Escape" });
    }
    stored.pop();
    single.task = { ...task, version: 4, labels: [turnier] };
    const save = screen.getByRole("button", { name: "Speichern" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    const again = await screen.findByRole("button", { name: "Trotzdem speichern" });
    delete failing["PUT /tasks/a1"];
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    expect(await sent("PUT")).toMatchObject({ version: 4, labelIds });
  });

  it.each([
    ["offers", ["tasks.read", "tasks.labels"], 1],
    ["hides", ["tasks.read"], 0],
  ])("%s the labels dialog", async (_, permissions, count) => {
    open("/vereine/t1/aufgaben?ansicht=liste", { access: { grants: [granted("youth", ...permissions)] } });
    await (await main()).findByRole("link", { name: /Halle buchen/ });
    expect(screen.queryAllByRole("button", { name: "Labels verwalten" })).toHaveLength(count);
  });
});
