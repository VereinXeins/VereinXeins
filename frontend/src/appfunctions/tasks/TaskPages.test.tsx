import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, Task, TaskDetail, Tenant } from "../../api/gen";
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
  dueDate: dayFromToday(-2), nextStep: "Anrufen", stepsDone: 1, stepsTotal: 2, comments: 0, canEdit: true, officeInCharge: false,
};
const detail: TaskDetail = {
  task, description: "Für das Turnier.", createdBy: ada, createdAt: "2026-12-01T10:00:00Z", comments: [],
  steps: [
    { id: "s1", title: "Termin klären", done: true, doneAt: "2026-12-02T10:00:00Z", doneBy: ada },
    { id: "s2", title: "Anrufen", done: false },
  ],
};

type Options = { tasks?: Task[]; single?: TaskDetail; access?: Partial<Tenant>; failing?: Record<string, { status: number; code: string }> };

function open(at: string, { tasks = [task], single = detail, access = {}, failing = {} }: Options = {}) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth", "tasks.read", "tasks.create")], appFunctions: ["tasks"], ...access };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname.replace("/api/tenants/t1", "");
      const bodies: Record<string, unknown> = {
        "/api/auth/me": me,
        "/areas": [{ ...jugend, version: 1 }, { id: 2, version: 1, name: "Senioren", active: true }],
        "/areas/1/offices": [{ id: 7, version: 1, areaId: 1, name: "Jugendwart", holder: zoe, deputy: { id: 3, displayName: "Max" } }],
        "/task-assignees": [ada, zoe],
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
  it("shows own tasks first and marks overdue ones in words", async () => {
    const others = { ...task, id: "a2", title: "Pokale", responsible: { ...zoe, hasAccess: true } };
    const paused = { ...task, id: "a3", title: "Ruht", area: { ...jugend, active: false } };
    open("/vereine/t1/aufgaben", { tasks: [task, others, paused] });
    const row = await (await main()).findByRole("link", { name: /Halle buchen/ });
    expect(row).toHaveTextContent("seit 2 Tagen überfällig");
    expect(row).toHaveTextContent("1 von 2 Teilschritten");
    expect(row).toHaveAttribute("href", "/vereine/t1/aufgaben/a1");
    expect(screen.queryByText("Pokale")).not.toBeInTheDocument();
    expect(screen.queryByText("Ruht")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Status")).not.toBeInTheDocument();
  });

  it("keeps filters in the address and loads finished tasks only when needed", async () => {
    const router = open("/vereine/t1/aufgaben/alle", { tasks: [task, { ...task, id: "a2", title: "Fertig", status: "done" }] });
    await (await main()).findByRole("link", { name: /Halle buchen/ });
    expect(requests("GET").some((r) => r.url.includes("includeClosed=true"))).toBe(false);
    choose("Status", "Erledigt");
    expect(await (await main()).findByRole("link", { name: /Fertig/ })).toBeInTheDocument();
    expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument();
    expect(router.state.location.search).toEqual({ status: "done" });
    expect(requests("GET").some((r) => r.url.includes("includeClosed=true"))).toBe(true);
  });

  it("hides loaded tasks as soon as access is refused", async () => {
    const failing: Options["failing"] = {};
    const { queryClient } = open("/vereine/t1/aufgaben/alle", { failing });
    await (await main()).findByRole("link", { name: /Halle buchen/ });
    failing["GET /tasks"] = { status: 404, code: "not_found" };
    await queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId: "t1" } }) });
    await waitFor(() => expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument());
  });

  it("names the deputy when nobody is responsible", async () => {
    open("/vereine/t1/aufgaben", { tasks: [{ ...task, responsible: undefined, deputy: { ...ada, hasAccess: true } }] });
    expect(await (await main()).findByRole("link", { name: /Halle buchen/ })).toHaveTextContent("Ada (Vertretung)");
  });

  it("offers creating only with the permission for it", async () => {
    open("/vereine/t1/aufgaben/alle", { access: { grants: [granted("youth", "tasks.read")] } });
    expect(await screen.findByText(task.title)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aufgabe anlegen" })).not.toBeInTheDocument();
  });

  it("offers creating to who manages all tasks", async () => {
    open("/vereine/t1/aufgaben/alle", { access: { grants: [granted("youth", "tasks.manage")] } });
    expect(await screen.findByRole("button", { name: "Aufgabe anlegen" })).toBeInTheDocument();
  });

  it("is not reachable without a permission to read tasks", async () => {
    const router = open("/vereine/t1/aufgaben/alle", { access: { grants: [granted("youth", "tasks.create")] } });
    await waitFor(() => expect(router.state.location.pathname).not.toContain("aufgaben"));
  });

  it("is not reachable while the app function is off", async () => {
    const router = open("/vereine/t1/aufgaben", { access: { appFunctions: [] } });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(screen.queryByRole("button", { name: "Aufgaben" })).not.toBeInTheDocument();
  });
});

describe("TaskDialog", () => {
  it("suggests the holder of the office and leaves out people without access", async () => {
    const router = open("/vereine/t1/aufgaben", { tasks: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe anlegen" }));
    const save = screen.getByRole("button", { name: "Anlegen" });
    fireEvent.change(screen.getByLabelText(/Was ist zu tun/), { target: { value: "Turnier" } });
    expect(save).toBeDisabled();
    choose(/Bereich/, "Jugend");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Verantwortlich" })).toHaveTextContent("Ada"));
    await waitFor(() => expect(save).toBeEnabled());
    choose("Amt", "Jugendwart");
    expect(screen.getByRole("combobox", { name: "Verantwortlich" })).toHaveTextContent("Zoe");
    expect(screen.getByText(/nicht auswählbar: Max/)).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(router.state.location.pathname).toBe("/vereine/t1/aufgaben/a1"));
    expect(await sent("POST")).toEqual({ title: "Turnier", description: "", areaId: 1, officeId: 7, responsibleId: 2, priority: "normal" });
  });

  it("does not replace people who were already chosen", async () => {
    open("/vereine/t1/aufgaben/a1");
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Verantwortlich" })).toHaveTextContent("Ada"));
    choose("Amt", "Jugendwart");
    expect(screen.getByRole("combobox", { name: "Verantwortlich" })).toHaveTextContent("Ada");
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
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Verantwortlich" }));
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
    choose("Status", "Wartet auf Zulieferung");
    const save = await screen.findByRole("button", { name: "Speichern" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Auf wen wartest du/), { target: { value: "Staffelleitung" } });
    fireEvent.click(save);
    await waitFor(async () => expect(await sent("PUT")).toEqual({ version: 3, status: "waiting", waitingFor: "Staffelleitung" }));
  });

  it("only offers comments to people who may not edit", async () => {
    open("/vereine/t1/aufgaben/a1", { single: { ...detail, task: { ...task, canEdit: false } } });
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
});
