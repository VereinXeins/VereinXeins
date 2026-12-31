import { onlineManager, QueryClient } from "@tanstack/react-query";
import { createBrowserHistory, createMemoryHistory, RouterProvider, type RouterHistory } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { AddTaskStepRequest, Me, MyTask, OrderTaskStepsRequest, Task, TaskArea, TaskColumn, TaskDetail, TaskLabel, TaskOfficeOption, TaskStep, Tenant, UpdateTaskRequest, UpdateTaskStatusRequest, UpdateTaskStepRequest, UserRef } from "../../api/gen";
import { getTaskQueryKey, listMyTasksQueryKey, listTaskColumnsQueryKey, listTaskOfficesQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const ada = { id: 1, displayName: "Ada" };
const zoe = { id: 2, displayName: "Zoe" };
const max = { id: 3, displayName: "Max" };
const jugend = { id: 1, name: "Jugend", active: true };
const senioren = { id: 2, name: "Senioren", active: true };
const jugendwart: TaskOfficeOption = { id: 7, name: "Jugendwart", holder: zoe, deputy: max };
const kasse: TaskOfficeOption = { id: 8, name: "Kasse", holder: zoe };
const labels: TaskLabel[] = [
  { id: "l1", version: 1, name: "Turnier" },
  { id: "l2", version: 1, name: "Presse" },
];

const detailOf = (change: Partial<Task> = {}, rest: Partial<TaskDetail> = {}): TaskDetail => ({
  task: {
    id: "a1", version: 3, title: "Halle buchen", area: jugend, responsible: { ...ada, hasAccess: true }, priority: "normal", status: "open",
    stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, labels: [], ...change,
  },
  description: "Für das Turnier.", createdBy: ada, createdAt: "2026-12-01T10:00:00Z", comments: [], steps: [], ...rest,
});
const step = (id: string, title: string, change: Partial<TaskStep> = {}): TaskStep => ({ id, title, done: false, canCheck: true, ...change });
const withSteps = (...steps: TaskStep[]) => detailOf({ stepsDone: steps.filter((s) => s.done).length, stepsTotal: steps.length }, { steps });
const stored = { title: "Halle buchen", description: "Für das Turnier.", areaId: 1, responsibleId: 1, priority: "normal" };

type Failure = { status: number; code: string };
type Options = { detail?: TaskDetail; access?: Partial<Tenant>; areas?: TaskArea[]; assignees?: Record<number, UserRef[]>; failing?: Record<string, Failure>; columns?: TaskColumn[]; /** Ada may only edit while she is in charge. */ onlyInCharge?: boolean; /** Failed requests are repeated, as in the app. */ retry?: number; history?: RouterHistory };

// Keeps one task the way the server does: every change needs the current version and raises it.
function open(address: string, { detail = detailOf(), access = {}, areas = [jugend, senioren], assignees = { 1: [ada, zoe], 2: [ada] }, failing = {}, columns = [], onlyInCharge = false, retry = 0, history }: Options = {}) {
  const server = { detail, failing, offices: [jugendwart, kasse], running: 0, atOnce: 0, delay: 0, offline: false };
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth", "tasks.read", "tasks.create")], appFunctions: ["tasks"], ...access };
  const district: Tenant = { ...tenant, id: "t2", name: "Bezirk Nord", kind: "district" };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant, district], privateTenantId: "p1" };
  const people = (id: number | undefined) => { const found = [ada, zoe, max].find((p) => p.id === id); return found && { ...found, hasAccess: true }; };

  const change = (next: Partial<Task>, rest: Partial<TaskDetail> = {}) => (server.detail = { ...server.detail, ...rest, task: { ...server.detail.task, ...next, version: server.detail.task.version + 1 } });
  const answer = (request: Request, path: string, url: URL, body: unknown): unknown => {
    const { task } = server.detail;
    if (request.method === "PUT" && path.endsWith("/status")) {
      const { status, waitingFor } = body as UpdateTaskStatusRequest;
      return change({ status, waitingFor });
    }
    const { steps } = server.detail;
    const withSteps = (next: TaskStep[]) => change({ stepsDone: next.filter((s) => s.done).length, stepsTotal: next.length }, { steps: next });
    if (request.method === "PUT" && path.includes("/steps/")) {
      const { title, done, assignment } = body as UpdateTaskStepRequest;
      if (done && server.detail.task.status === "open") {
        change({ status: "in_progress" });
      }
      const assigned = assignment && { responsible: people(assignment.responsibleId), office: undefined, dueDate: assignment.dueDate };
      return withSteps(steps.map((s) => (path.endsWith(s.id) ? { ...s, title, done, ...assigned } : s)));
    }
    if (request.method === "PUT" && path.endsWith("/step-order")) {
      return withSteps((body as OrderTaskStepsRequest).stepIds.map((id) => steps.find((s) => s.id === id)!));
    }
    if (request.method === "POST" && path.endsWith("/steps")) {
      return withSteps([...steps, step(`s${steps.length + 1}`, (body as AddTaskStepRequest).title)]);
    }
    if (request.method === "DELETE") {
      return withSteps(steps.filter((s) => !path.endsWith(s.id)));
    }
    if (request.method === "PUT") {
      const { title, description, areaId, officeId, responsibleId, deputyId, dueDate, priority, labelIds } = body as UpdateTaskRequest;
      const office = server.offices.find((o) => o.id === officeId);
      return change(
        {
          canEdit: !onlyInCharge || responsibleId === 1, title, priority, dueDate, area: areaId === 2 ? senioren : task.area, office: office && { id: office.id, name: office.name }, officeInCharge: !!office && !responsibleId,
          responsible: people(responsibleId ?? office?.holder?.id), deputy: people(deputyId ?? (responsibleId ? undefined : office?.deputy?.id)),
          labels: labelIds ? labels.filter((l) => labelIds.includes(l.id)).map(({ id, name }) => ({ id, name })) : task.labels,
        },
        { description: description.trim() },
      );
    }
    if (request.method === "POST") {
      return server.detail;
    }
    const mine: MyTask = { ...task, id: task.id, tenant: { id: "t1", name: "TTV" }, private: false, deputy: false, role: "deputy", ownSteps: steps.filter((s) => !s.done), task };
    const fixed: Record<string, unknown> = {
      "/api/auth/me": me, "/api/my-tasks": [mine], "/areas": areas.map((a) => ({ ...a, version: 1 })), "/task-offices": url.searchParams.get("areaId") === "1" ? server.offices : [],
      "/task-assignees": assignees[Number(url.searchParams.get("areaId"))], "/task-labels": labels, "/task-columns": columns, "/tasks": [task],
    };
    return fixed[path] ?? (path === `/tasks/${task.id}` ? server.detail : []);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/api\/tenants\/(t1|p1)/, "");
      const writes = request.method !== "GET";
      const body: unknown = writes && request.method !== "DELETE" ? await request.clone().json() : undefined;
      if (server.offline) {
        throw new TypeError("Failed to fetch");
      }
      if (writes) {
        server.atOnce = Math.max(server.atOnce, ++server.running);
        await new Promise((resolve) => setTimeout(resolve, server.delay));
        server.running--;
      }
      if (path === "/task-columns") {
        // Later than the task.
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const { version, title } = (body ?? {}) as Partial<UpdateTaskStepRequest>;
      const outdated = version !== undefined && version !== server.detail.task.version;
      // Before the version, like the real one: who may not edit may only tick, and the title has to be the stored one.
      const onlyTicks = path.includes("/steps/") && server.detail.steps.some((s) => path.endsWith(s.id) && s.title === title && s.canCheck);
      const forbidden = writes && !path.endsWith("/comments") && !server.detail.task.canEdit && !onlyTicks;
      const failure = server.failing[`${request.method} ${path}`] ?? (forbidden ? { status: 403, code: "forbidden" } : outdated ? { status: 409, code: "outdated" } : undefined);
      const reply = failure ? { code: failure.code, message: "Das ging nicht." } : answer(request, path, url, body);
      return new Response(JSON.stringify(reply), { status: failure?.status ?? 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 0 } } });
  const router = createAppRouter(queryClient, history ?? createMemoryHistory({ initialEntries: [address] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, server, queryClient, change };
}

const board = "/vereine/t1/aufgaben";
const card = `${board}?karte=t1.a1`;
const requests = (method: string) => vi.mocked(fetch).mock.calls.map(([input]) => input as Request).filter((r) => r.method === method);
const sent = async () => Promise.all(requests("PUT").map((r) => r.clone().json() as Promise<Record<string, unknown>>));
const window_ = (name = "Halle buchen") => screen.findByRole("dialog", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const title = () => screen.getByRole("textbox", { name: "Titel" });
const description = () => screen.getByRole("textbox", { name: "Beschreibung" });
const due = () => within(screen.getByRole("dialog")).getByLabelText("Frist");
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const combobox = (name: string) => screen.findByRole("combobox", { name });
const choose = async (name: string, option: string) => {
  fireEvent.mouseDown(await combobox(name));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const saved = () => screen.findByText("Gespeichert");
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** With the calendar of a mouse user, which needs no second step. */
const pick = (value: string) => {
  fireEvent.pointerDown(due(), { pointerType: "mouse" });
  return type(due(), value);
};
/** Someone else saves something, without this window noticing. */
const meanwhile = ({ change }: ReturnType<typeof open>, ...given: Parameters<ReturnType<typeof open>["change"]>) => change(...given);

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
beforeEach(() => vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} })));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("opening and closing", () => {
  it("opens over the board, which stays as it is, and closes with Escape", async () => {
    const { router } = open(`${board}?bereich=1`);
    const link = await screen.findByRole("link", { name: "Halle buchen" });
    const list = link.closest("ul");
    link.focus();
    fireEvent.click(link);
    const dialog = await window_();
    expect(router.state.location.search).toEqual({ bereich: 1, karte: "t1.a1" });
    expect(list).toBeInTheDocument();
    // On a phone the focus in a text field would open the keyboard.
    expect(document.activeElement?.contains(await within(dialog).findByRole("textbox", { name: "Titel" }))).toBe(true);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await closed();
    expect(router.state.location.search).toEqual({ bereich: 1 });
    expect(screen.getByRole("link", { name: "Halle buchen" })).toHaveFocus();
    expect(list).toBeInTheDocument();
  });

  it("closes by going back, so that the card is not left in the history", async () => {
    const { router } = open(board);
    fireEvent.click(await screen.findByRole("link", { name: "Halle buchen" }));
    await window_();
    router.history.back();
    await closed();
    await router.navigate({ to: "/profil" });
    await router.navigate({ to: board });
    fireEvent.click(await screen.findByRole("link", { name: "Halle buchen" }));
    await window_();
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await closed();
    router.history.back();
    await waitFor(() => expect(router.state.location.pathname).toBe("/profil"));
  });

  it("never moves the page behind", async () => {
    // The page was scrolled before the router began to watch, so it would go back to the top.
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { router } = open("/");
    fireEvent.click((await screen.findAllByRole("link", { name: /Halle buchen/ }))[0]!);
    await window_();
    scrollTo.mockClear();
    router.history.back();
    await closed();
    await waitFor(() => expect(router.state.resolvedLocation?.search).toEqual({}));
    expect(scrollTo).not.toHaveBeenCalled();

    await router.navigate({ to: "/profil" });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
  });

  it("goes back only once, however often the button is pressed", async () => {
    const { router } = open("/profil");
    await screen.findByRole("heading", { name: "Mein Profil" });
    await router.navigate({ to: board });
    fireEvent.click(await screen.findByRole("link", { name: "Halle buchen" }));
    await window_();
    const close = screen.getByRole("button", { name: "Schließen" });
    fireEvent.click(close);
    fireEvent.click(close);
    await closed();
    expect(router.state.location.pathname).toBe(board);
  });

  it("stays on the page when it was opened by its address", async () => {
    const { router } = open(card);
    await window_();
    expect(await screen.findByRole("heading", { level: 1, name: "Aufgaben", hidden: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await closed();
    expect(router.state.location.href).toBe(board);
    // Nothing had the focus before, so it goes to the card.
    await waitFor(() => expect(screen.getByRole("link", { name: "Halle buchen" })).toHaveFocus());
  });

  it("leads from old links to the board with the window", async () => {
    const { router } = open(`${board}/a1`);
    await window_();
    expect(router.state.location.href).toBe(card);
  });

  it("leads from old private links to the private board with the window", async () => {
    const { router } = open("/privat/a1");
    await window_();
    expect(router.state.location.href).toBe("/privat?karte=p1.a1");
  });

  it.each([
    ["the start page", "/", /Halle buchen/],
    ["the own tasks of all clubs", "/meine-aufgaben", /Halle buchen/],
    ["the overview", "/vereine/t1/uebersicht", /Halle buchen/],
    ["the list", `${board}?ansicht=liste`, /Halle buchen/],
  ])("opens over %s without leaving it", async (_, page, name) => {
    const { router } = open(page);
    const before = await screen.findAllByRole("link", { name });
    fireEvent.click(before[0]!);
    await window_();
    expect(router.state.location.pathname).toBe(page.split("?")[0]);
    expect(router.state.location.search).toMatchObject({ karte: "t1.a1" });
    expect(before[0]).toBeInTheDocument();
  });

  it("leaves the club of the navigation alone", async () => {
    const { router } = open("/vereine/t2/uebersicht?karte=t1.a1");
    const dialog = await window_();
    expect(within(dialog).getByText("TTV")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Verein wechseln/, hidden: true })).toHaveTextContent("Bezirk Nord");
    expect(router.state.location.pathname).toBe("/vereine/t2/uebersicht");
  });

  it.each(["karte=unsinn", "karte=t1.", "karte=.a1", "karte=7", "karte=fremd.a1", 'karte=["t1.a1"]'])("ignores %s", async (search) => {
    open(`${board}?${search}`);
    expect(await screen.findByRole("link", { name: "Halle buchen" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ignores cards of a club that shows no tasks", async () => {
    open("/?karte=t1.a1", { access: { appFunctions: [] } });
    expect(await screen.findByRole("heading", { name: "Hallo Ada" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["gone", { status: 404, code: "not_found" }],
    ["forbidden", { status: 403, code: "forbidden" }],
    ["no task at all", { status: 400, code: "invalid" }],
  ])("says so when the task is %s", async (_, failure) => {
    open(card, { failing: { "GET /tasks/a1": failure } });
    const dialog = await window_("Aufgabe");
    expect(await within(dialog).findByText("Diese Aufgabe gibt es nicht mehr, oder du darfst sie nicht sehen.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Schließen" }));
    await closed();
  });

  it("opens the window for a task that was just created", async () => {
    const { router } = open(board);
    fireEvent.click(await screen.findByRole("button", { name: "Aufgabe" }));
    type(await screen.findByRole("textbox", { name: "Was ist zu tun?" }), "Halle buchen");
    fireEvent.mouseDown(await combobox("Bereich"));
    fireEvent.click(await screen.findByRole("option", { name: "Jugend" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Anlegen" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await window_();
    expect(router.state.location.search).toEqual({ karte: "t1.a1" });
  });
});

describe("the board behind", () => {
  const renamed: TaskColumn[] = [
    { status: "done", version: 1, name: "Geschafft" },
    { status: "idea", version: 1 },
    { status: "open", version: 1 },
    { status: "in_progress", version: 1, name: "Läuft gerade" },
    { status: "waiting", version: 1 },
  ];

  it.each([["the start page", "/"], ["the own tasks of all clubs", "/meine-aufgaben"], ["the board", board]])("names and orders the statuses as the club of the card does over %s", async (_, page) => {
    open(`${page}?karte=t1.a1`, { columns: renamed, detail: detailOf({ status: "in_progress" }) });
    // From the start, not only after the standard name.
    expect(await combobox("Status")).toHaveTextContent("Läuft gerade");
    fireEvent.mouseDown(await combobox("Status"));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Geschafft", "Idee", "Offen", "Läuft gerade", "Wartet auf", "Verworfen"]);
  });

  it("keeps what is being written when the names of the columns are loaded again after an error", async () => {
    const { queryClient } = open(card, { failing: { "GET /task-columns": { status: 500, code: "internal" } } });
    await window_();
    type(await screen.findByRole("textbox", { name: "Beschreibung" }), "Noch nicht fertig");
    await act(() => queryClient.refetchQueries({ queryKey: listTaskColumnsQueryKey({ path: { tenantId: "t1" } }) }));
    expect(description()).toHaveValue("Noch nicht fertig");
  });

  it("gives the focus back to the card in its new column", async () => {
    open(board);
    const link = await screen.findByRole("link", { name: "Halle buchen" });
    link.focus();
    fireEvent.click(link);
    await window_();
    await choose("Status", "In Arbeit");
    await saved();
    expect((await sent())[0]).toEqual({ status: "in_progress", version: 3 });
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await closed();
    const column = screen.getByRole("region", { name: /^In Arbeit 1$/ });
    await waitFor(() => expect(within(column).getByRole("link", { name: "Halle buchen" })).toHaveFocus());
  });

  it("opens no window for dragging a card or for its menu", async () => {
    const { router } = open(board);
    const item = (await screen.findByRole("link", { name: "Halle buchen" })).closest("li")!;
    const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(item, { dataTransfer });
    fireEvent.dragEnd(item, { dataTransfer });
    fireEvent.click(screen.getByRole("button", { name: "„Halle buchen“ verschieben" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /In Arbeit/ }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(router.state.location.search).toEqual({});
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("title", () => {
  it("is saved with Enter and says so", async () => {
    const { server } = open(card);
    await window_();
    type(title(), "Halle mieten");
    fireEvent.keyDown(title(), { key: "Enter" });
    expect(await saved()).toHaveAttribute("role", "status");
    fireEvent.blur(title());
    expect(await sent()).toEqual([{ ...stored, title: "Halle mieten", version: 3 }]);
    expect(server.detail.task.title).toBe("Halle mieten");
    expect(await window_("Halle mieten")).toBeInTheDocument();
  });

  it("is saved when the field is left", async () => {
    open(card);
    await window_();
    type(title(), "Halle mieten");
    expect(requests("PUT")).toHaveLength(0);
    fireEvent.blur(title());
    await saved();
    expect(await sent()).toMatchObject([{ title: "Halle mieten" }]);
  });

  it("goes back to the saved one when it is emptied", async () => {
    open(card);
    await window_();
    type(title(), "  ");
    fireEvent.blur(title());
    expect(title()).toHaveValue("Halle buchen");
    expect(requests("PUT")).toHaveLength(0);
  });

  it("goes back to the saved one with Escape and leaves the window open", async () => {
    open(card);
    await window_();
    type(title(), "Halle mieten");
    fireEvent.keyDown(title(), { key: "Escape" });
    expect(title()).toHaveValue("Halle buchen");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(title(), { key: "Escape" });
    await closed();
    expect(requests("PUT")).toHaveLength(0);
  });

  it("is saved when the window is closed while typing", async () => {
    const { server } = open(card);
    await window_();
    title().focus();
    type(title(), "Halle mieten");
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await closed();
    expect(server.detail.task.title).toBe("Halle mieten");
  });

  it("stays in the field when saving fails and can be sent again", async () => {
    const { server } = open(card, { failing: { "PUT /tasks/a1": { status: 500, code: "internal" } } });
    await window_();
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    expect(await screen.findByRole("alert")).toHaveTextContent("Das ging nicht.");
    expect(title()).toHaveValue("Halle mieten");
    server.failing = {};
    fireEvent.click(screen.getByRole("button", { name: "Noch einmal versuchen" }));
    await saved();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(server.detail.task.title).toBe("Halle mieten");
  });
});

describe("description", () => {
  it("is saved with its button only", async () => {
    open(card);
    await window_();
    expect(screen.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument();
    type(description(), "Für zwei Turniere.");
    fireEvent.blur(description());
    expect(requests("PUT")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await saved();
    expect(await sent()).toEqual([{ ...stored, description: "Für zwei Turniere.", version: 3 }]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument());
  });

  it.each(["Beschreibung", "Dein Kommentar", "Neuer Teilschritt"])("asks before unsaved text of „%s“ is lost", async (name) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    open(card);
    await window_();
    type(screen.getByRole("textbox", { name }), "Noch nicht fertig");
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0]![0]).toContain("Noch nicht gespeichert");
    expect(screen.getByRole("textbox", { name })).toHaveValue("Noch nicht fertig");

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await closed();
    expect(requests("PUT")).toHaveLength(0);
  });

  it("asks as well when the browser goes back", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    window.history.replaceState(null, "", board);
    const history = createBrowserHistory();
    open(board, { history });
    fireEvent.click(await screen.findByRole("link", { name: "Halle buchen" }));
    await window_();
    type(description(), "Noch nicht fertig");
    window.history.back();
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.location.search).toBe("?karte=t1.a1"));
    expect(description()).toHaveValue("Noch nicht fertig");

    confirm.mockReturnValue(true);
    window.history.back();
    await closed();
    history.destroy();
  });

  it("does not ask when nothing was typed", async () => {
    const confirm = vi.spyOn(window, "confirm");
    open(card);
    await window_();
    type(description(), "Anders");
    type(description(), "Für das Turnier.");
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await closed();
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("the other fields", () => {
  it.each<[string, () => Promise<void> | boolean, Record<string, unknown>]>([
    ["priority", () => choose("Priorität", "Wichtig"), { priority: "important" }],
    ["due date", () => pick("2027-01-15"), { dueDate: "2027-01-15" }],
    ["person", () => choose("Zuständig", "Zoe"), { responsibleId: 2 }],
    ["deputy", () => choose("Vertretung", "Zoe"), { deputyId: 2 }],
    ["nobody", () => choose("Zuständig", "niemand"), { responsibleId: undefined }],
    ["office", () => choose("Zuständig", "Jugendwart"), { officeId: 7, responsibleId: undefined }],
    ["area", () => choose("Bereich", "Senioren"), { areaId: 2 }],
  ])("sends only its own change: %s", async (_, act, change) => {
    open(card);
    await window_();
    await act();
    await saved();
    expect(await sent()).toEqual([JSON.parse(JSON.stringify({ ...stored, ...change, version: 3 }))]);
  });

  it("leaves labels out of every request but its own", async () => {
    open(card, { detail: detailOf({ labels: [{ id: "l1", name: "Turnier" }] }) });
    await window_();
    fireEvent.mouseDown(await combobox("Labels"));
    fireEvent.click(await screen.findByRole("option", { name: "Presse" }));
    await saved();
    expect(await sent()).toEqual([{ ...stored, labelIds: ["l1", "l2"], version: 3 }]);
  });

  it("offers no labels to choose while their list is missing", async () => {
    open(card, { detail: detailOf({ labels: [{ id: "l1", name: "Turnier" }] }), failing: { "GET /task-labels": { status: 500, code: "internal" } } });
    const dialog = await window_();
    expect(within(dialog).getByText("Turnier")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Labels" })).not.toBeInTheDocument();
  });

  it("waits with a typed date until the field is left", async () => {
    open(card);
    await window_();
    const field = due();
    fireEvent.keyDown(field, { key: "2" });
    type(field, "0002-01-15");
    type(field, "2027-01-15");
    expect(requests("PUT")).toHaveLength(0);
    fireEvent.blur(field);
    await saved();
    expect(await sent()).toMatchObject([{ dueDate: "2027-01-15" }]);
  });

  it("saves quick changes one after the other, each on top of the one before", async () => {
    const { server } = open(card);
    server.delay = 30;
    await window_();
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    await choose("Priorität", "Wichtig");
    await choose("Priorität", "Sehr wichtig");
    pick("2027-01-15");
    expect(screen.getByRole("combobox", { name: "Priorität" })).toHaveTextContent("Sehr wichtig");
    expect(screen.getByText("Wird gespeichert …")).toBeInTheDocument();
    await waitFor(() => expect(server.detail.task).toMatchObject({ title: "Halle mieten", priority: "very_important", dueDate: "2027-01-15", version: 7 }));
    expect(server.atOnce).toBe(1);
    expect((await sent()).map((b) => b.version)).toEqual([3, 4, 5, 6]);
  });

  it("ticks a step right after a change of the title", async () => {
    const { server } = open(card, { detail: detailOf({ stepsTotal: 1 }, { steps: [{ id: "s1", title: "Anrufen", done: false, canCheck: true }] }) });
    server.delay = 30;
    await window_();
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    fireEvent.click(screen.getByRole("checkbox", { name: /Anrufen/ }));
    await waitFor(() => expect(server.detail.steps[0]!.done).toBe(true));
    expect(server.atOnce).toBe(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("finishes the task right after a change of the title", async () => {
    const { server } = open(card);
    server.delay = 30;
    await window_();
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    fireEvent.click(screen.getByRole("button", { name: "Aufgabe erledigt" }));
    await waitFor(() => expect(server.detail.task).toMatchObject({ status: "done", title: "Halle mieten" }));
    expect(server.atOnce).toBe(1);
  });
});

describe("changes by someone else", () => {
  it("saves anyway when another field was changed", async () => {
    const opened = open(card);
    await window_();
    meanwhile(opened, { priority: "important" });
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    await saved();
    expect(opened.server.detail.task).toMatchObject({ title: "Halle mieten", priority: "important" });
    expect((await sent()).map((b) => b.version)).toEqual([3, 4]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("asks when the same field was changed and then replaces it", async () => {
    const opened = open(card);
    await window_();
    meanwhile(opened, { title: "Halle absagen" });
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    expect(await screen.findByRole("alert")).toHaveTextContent("Halle absagen");
    expect(title()).toHaveValue("Halle mieten");
    expect(opened.server.detail.task.title).toBe("Halle absagen");
    fireEvent.click(screen.getByRole("button", { name: "Meine Eingabe speichern" }));
    await waitFor(() => expect(opened.server.detail.task.title).toBe("Halle mieten"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("keeps the other change when the person decides so", async () => {
    const opened = open(card);
    await window_();
    meanwhile(opened, { priority: "important" });
    await choose("Priorität", "Sehr wichtig");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wichtig");
    fireEvent.click(screen.getByRole("button", { name: "Gespeichertes behalten" }));
    expect(screen.getByRole("combobox", { name: "Priorität" })).toHaveTextContent(/^Wichtig/);
    expect(opened.server.detail.task.priority).toBe("important");
  });

  it("notices a change that arrived while the text was being written", async () => {
    const opened = open(card);
    await window_();
    type(description(), "Für zwei Turniere.");
    meanwhile(opened, {}, { description: "Von Zoe." });
    await opened.queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId: "t1", taskId: "a1" } }) });
    expect(description()).toHaveValue("Für zwei Turniere.");
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Von Zoe.");
    expect(opened.server.detail.description).toBe("Von Zoe.");
  });
});

describe("office, person and area", () => {
  const office = { id: 7, name: "Jugendwart" };
  const people = async () => {
    const [body] = await sent();
    const { officeId, responsibleId, deputyId } = body!;
    return { officeId, responsibleId, deputyId };
  };
  const changePriority = async () => {
    await choose("Priorität", "Wichtig");
    await saved();
  };

  it("does not store the people of an office", async () => {
    open(card, { detail: detailOf({ office, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: { ...max, hasAccess: false } }) });
    await window_();
    expect(await combobox("Zuständig")).toHaveTextContent("Jugendwart");
    expect(screen.getByText(/Zurzeit Zoe, Vertretung Max/)).toBeInTheDocument();
    expect(screen.getByText(/Ohne Zugang zum Bereich: Max/)).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Vertretung" })).not.toBeInTheDocument();
    await changePriority();
    expect(await people()).toEqual({ officeId: 7 });
  });

  it("keeps a deputy stored on the task whose office has none", async () => {
    open(card, { detail: detailOf({ office: { id: 8, name: "Kasse" }, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: { ...max, hasAccess: true } }) });
    await window_();
    await changePriority();
    expect(await people()).toEqual({ officeId: 8, deputyId: 3 });
  });

  it("does not take over the office's people when switching to a person", async () => {
    open(card, { detail: detailOf({ office, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: { ...max, hasAccess: false } }) });
    await window_();
    await choose("Zuständig", "Ada");
    await saved();
    expect(await people()).toEqual({ responsibleId: 1 });
  });

  it("keeps office and person until someone chooses", async () => {
    open(card, { detail: detailOf({ office, deputy: { ...zoe, hasAccess: true } }) });
    await window_();
    expect(await screen.findByText(/Zuständig ist Ada, nicht das Amt Jugendwart/)).toBeInTheDocument();
    await changePriority();
    expect(await people()).toEqual({ officeId: 7, responsibleId: 1, deputyId: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Auf das Amt umstellen" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    expect((await sent())[1]).toMatchObject({ officeId: 7, version: 4 });
    expect((await sent())[1]).not.toHaveProperty("responsibleId");
    await waitFor(() => expect(screen.queryByText(/nicht das Amt/)).not.toBeInTheDocument());
  });

  it("does not save the same person as deputy", async () => {
    open(card);
    await window_();
    await choose("Vertretung", "Ada");
    expect(screen.getByText(/eine andere Person/)).toBeInTheDocument();
    expect(requests("PUT")).toHaveLength(0);
    await choose("Zuständig", "Zoe");
    await saved();
    expect(await people()).toEqual({ responsibleId: 2, deputyId: 1 });
  });

  it("offers someone without access only where they already are", async () => {
    open(card, { detail: detailOf({ deputy: { ...max, hasAccess: false } }) });
    await window_();
    expect(await combobox("Vertretung")).toHaveTextContent("Max (kein Zugang mehr)");
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Zuständig" }));
    expect(await screen.findByRole("option", { name: "Zoe" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Max/ })).not.toBeInTheDocument();
  });

  it("asks before a new area takes the people away", async () => {
    const { server } = open(card, { detail: detailOf({ responsible: { ...zoe, hasAccess: true }, deputy: { ...ada, hasAccess: true } }) });
    await window_();
    await choose("Bereich", "Senioren");
    expect(await screen.findByRole("alert")).toHaveTextContent("Nicht im Bereich Senioren: Zoe.");
    expect(requests("PUT")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    expect(screen.getByRole("combobox", { name: "Bereich" })).toHaveTextContent("Jugend");

    await choose("Bereich", "Senioren");
    fireEvent.click(await screen.findByRole("button", { name: "Trotzdem wechseln" }));
    await waitFor(() => expect(server.detail.task.area.name).toBe("Senioren"));
    expect(await sent()).toEqual([{ title: "Halle buchen", description: "Für das Turnier.", areaId: 2, deputyId: 1, priority: "normal", version: 3 }]);
  });
});

describe("steps while others work on them", () => {
  const two = () => withSteps(step("s1", "Anrufen"), step("s2", "Mailen"));
  const rename = (from: TaskDetail, id: string, change: Partial<TaskStep>) => ({ steps: from.steps.map((s) => (s.id === id ? { ...s, ...change } : s)) });
  const editStep = async (number: number, title: string) => {
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    type(screen.getByLabelText(`Teilschritt ${number}`), title);
    press("Speichern");
  };

  it("ticks a step that was renamed meanwhile without bringing the old title back", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { title: "Vermieter anrufen" }));
    fireEvent.click(box(/Anrufen/));
    await saved();
    expect(opened.server.detail.steps[0]).toMatchObject({ title: "Vermieter anrufen", done: true });
    expect(await screen.findByRole("checkbox", { name: /Vermieter anrufen/ })).toBeChecked();
  });

  it("does so as well for who may only tick", async () => {
    const detail = two();
    const opened = open(card, { detail: { ...detail, task: { ...detail.task, canEdit: false } } });
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { title: "Vermieter anrufen" }));
    fireEvent.click(box(/Anrufen/));
    await saved();
    expect(opened.server.detail.steps[0]).toMatchObject({ title: "Vermieter anrufen", done: true });
  });

  it("renames a step that was ticked meanwhile without taking the tick away", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { done: true }));
    await editStep(1, "Vermieter anrufen");
    await saved();
    expect(opened.server.detail.steps[0]).toMatchObject({ title: "Vermieter anrufen", done: true });
  });

  it("takes a tick back right after setting it", async () => {
    const { server } = open(card, { detail: two() });
    await window_();
    fireEvent.click(box(/Anrufen/));
    await waitFor(() => expect(server.detail.steps[0]!.done).toBe(true));
    await saved();
    fireEvent.click(box(/Anrufen/));
    await waitFor(() => expect(server.detail.steps[0]!.done).toBe(false));
    // The first tick has also started the task.
    expect((await sent()).map((b) => b.version)).toEqual([3, 5]);
    // And without waiting for the first one.
    server.delay = 30;
    fireEvent.click(box(/Mailen/));
    expect(box(/Mailen/)).toBeChecked();
    fireEvent.click(box(/Mailen/));
    expect(box(/Mailen/)).not.toBeChecked();
    await waitFor(() => expect(requests("PUT")).toHaveLength(4));
    await saved();
    expect(server.detail.steps[1]!.done).toBe(false);
    expect(box(/Mailen/)).not.toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not send an old title behind a change that has loaded a new one", async () => {
    const opened = open(card, { detail: two() });
    opened.server.delay = 30;
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { title: "Vermieter anrufen" }));
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    fireEvent.click(box(/Anrufen/));
    await waitFor(() => expect(opened.server.detail.steps[0]!.done).toBe(true));
    expect(opened.server.detail).toMatchObject({ task: { title: "Halle mieten" }, steps: [{ title: "Vermieter anrufen" }, {}] });
  });

  it("keeps both ticks when two people tick different steps", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s2", { done: true }));
    fireEvent.click(box(/Anrufen/));
    await saved();
    expect(opened.server.detail.steps.map((s) => s.done)).toEqual([true, true]);
  });

  it("adds a step although another one was ticked meanwhile", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s2", { done: true }));
    type(screen.getByRole("textbox", { name: "Neuer Teilschritt" }), "Kuchen backen");
    press("Hinzufügen");
    await saved();
    expect(opened.server.detail.steps.map((s) => [s.title, s.done])).toEqual([["Anrufen", false], ["Mailen", true], ["Kuchen backen", false]]);
  });

  it("asks when somebody else has renamed the same step, and replaces it the second time", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { title: "Vermieter anrufen" }));
    await editStep(1, "Hausmeister anrufen");
    expect(await screen.findByText(/inzwischen jemand anderes geändert/)).toBeInTheDocument();
    expect(opened.server.detail.steps[0]!.title).toBe("Vermieter anrufen");
    expect(screen.getByLabelText("Teilschritt 1")).toHaveValue("Hausmeister anrufen");
    expect(await screen.findByText(/Jetzt gespeichert: „Vermieter anrufen“/)).toBeInTheDocument();
    press("Speichern");
    await waitFor(() => expect(opened.server.detail.steps[0]!.title).toBe("Hausmeister anrufen"));
  });

  it("changes the due date of a step without touching who somebody else has put in charge", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { responsible: { ...zoe, hasAccess: true } }));
    type(within(screen.getByLabelText("Teilschritt 1").closest("form")!).getByLabelText("Frist"), "2027-01-15");
    press("Speichern");
    await saved();
    expect(opened.server.detail.steps[0]).toMatchObject({ responsible: { id: 2 }, dueDate: "2027-01-15" });
  });

  it("removes a step only as it was shown", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const opened = open(card, { detail: two() });
    await window_();
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    meanwhile(opened, {}, rename(opened.server.detail, "s1", { title: "Vermieter anrufen" }));
    press("Teilschritt 1 entfernen");
    expect(await screen.findByText(/inzwischen jemand anderes geändert/)).toBeInTheDocument();
    expect(requests("DELETE")).toHaveLength(0);
    expect(await screen.findByLabelText("Teilschritt 1")).toHaveValue("Vermieter anrufen");
    press("Teilschritt 1 entfernen");
    await waitFor(() => expect(opened.server.detail.steps.map((s) => s.id)).toEqual(["s2"]));
  });

  it("sorts although a step was ticked meanwhile, but not if there is a new one", async () => {
    const opened = open(card, { detail: two() });
    await window_();
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    meanwhile(opened, {}, rename(opened.server.detail, "s2", { done: true }));
    press("Teilschritt 2 nach oben");
    await saved();
    expect(opened.server.detail.steps.map((s) => [s.id, s.done])).toEqual([["s2", true], ["s1", false]]);
    meanwhile(opened, {}, { steps: [...opened.server.detail.steps, step("s3", "Neu")] });
    press("Teilschritt 2 nach oben");
    expect(await screen.findByText(/inzwischen jemand anderes geändert/)).toBeInTheDocument();
    expect(opened.server.detail.steps.map((s) => s.id)).toEqual(["s2", "s1", "s3"]);
  });

  it("asks before finishing if somebody else has added an open step", async () => {
    const opened = open(card, { detail: withSteps(step("s1", "Anrufen", { done: true })) });
    await window_();
    meanwhile(opened, { stepsTotal: 2 }, { steps: [...opened.server.detail.steps, step("s2", "Neu")] });
    fireEvent.click(screen.getAllByRole("button", { name: "Aufgabe erledigt" })[0]!);
    expect(await screen.findByText("Ein Teilschritt ist noch offen.")).toBeInTheDocument();
    expect(opened.server.detail.task.status).toBe("open");
  });

  it("gives the own tasks of all clubs the new titles and dates with the answer", async () => {
    const { queryClient, server } = open("/meine-aufgaben?karte=t1.a1", { detail: two() });
    await window_();
    await waitFor(() => expect(queryClient.getQueryCache().findAll({ queryKey: listMyTasksQueryKey() }).some((q) => q.state.data)).toBe(true));
    server.failing = { "GET /api/my-tasks": { status: 500, code: "internal" } };
    fireEvent.click(await screen.findByRole("button", { name: "Teilschritte ändern" }));
    type(screen.getByLabelText("Teilschritt 1"), "Vermieter anrufen");
    type(within(screen.getByLabelText("Teilschritt 1").closest("form")!).getByLabelText("Frist"), "2027-01-15");
    press("Speichern");
    await saved();
    const [mine] = queryClient.getQueriesData<MyTask[]>({ queryKey: listMyTasksQueryKey() }).flatMap(([, tasks]) => tasks ?? []);
    expect(mine).toMatchObject({ nextDue: "2027-01-15", ownSteps: [{ title: "Vermieter anrufen" }, { title: "Mailen" }] });
  });
});

describe("a changed step", () => {
  it("is locked while it is saved, so that nothing chosen then gets lost", async () => {
    const { server } = open(card, { detail: withSteps(step("s1", "Anrufen")) });
    server.delay = 100;
    await window_();
    press("Teilschritte ändern");
    type(screen.getByLabelText("Teilschritt 1"), "Vermieter anrufen");
    const people = () => within(screen.getByLabelText("Teilschritt 1").closest("li")!).findByRole("combobox", { name: "Zuständig" });
    await people();
    press("Speichern");
    await screen.findByText("Wird gespeichert …");
    fireEvent.mouseDown(await people());
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    await saved();
    fireEvent.mouseDown(await people());
    expect(screen.getByRole("option", { name: "Zoe" })).toBeInTheDocument();
  });

  it("counts as ticked if somebody else in charge was a moment faster", async () => {
    const confirm = vi.spyOn(window, "confirm");
    const detail = withSteps(step("s1", "Anrufen"), step("s2", "Mailen"));
    const opened = open(card, { detail: { ...detail, task: { ...detail.task, canEdit: false } } });
    await window_();
    // From then on only that person may take the tick back.
    meanwhile(opened, { stepsDone: 1 }, { steps: [step("s1", "Anrufen", { done: true, canCheck: false }), step("s2", "Mailen")] });
    fireEvent.click(box(/Anrufen/));
    await saved();
    expect(box(/Anrufen/)).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    press("Schließen");
    await closed();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("stays open after „Fertig“ until it is saved or discarded", async () => {
    const { server } = open(card, { detail: withSteps(step("s1", "Anrufen"), step("s2", "Mailen")) });
    await window_();
    press("Teilschritte ändern");
    type(screen.getByLabelText("Teilschritt 1"), "Vermieter anrufen");
    type(screen.getByLabelText("Teilschritt 2"), "");
    press("Fertig");
    // One without a title can only be discarded.
    const [first, second] = screen.getAllByRole("button", { name: "Speichern" });
    expect(second).toBeDisabled();
    fireEvent.click(screen.getAllByRole("button", { name: "Verwerfen" })[1]!);
    expect(await screen.findByRole("checkbox", { name: /Mailen/ })).toBeInTheDocument();
    fireEvent.click(first!);
    expect(await screen.findByRole("checkbox", { name: /Vermieter anrufen/ })).toBeInTheDocument();
    expect(server.detail.steps.map((s) => s.title)).toEqual(["Vermieter anrufen", "Mailen"]);
  });
});

describe("closing right after a change", () => {
  const steps = () => withSteps(step("s1", "Anrufen"), step("s2", "Mailen"));
  const broken = { status: 500, code: "internal" };

  it.each<[string, string, () => void | Promise<void>, string]>([
    ["a tick", "PUT /tasks/a1/steps/s1", () => { fireEvent.click(box(/Anrufen/)); }, "Teilschritte"],
    ["a new order", "PUT /tasks/a1/step-order", () => { press("Teilschritte ändern"); press("Teilschritt 2 nach oben"); }, "Teilschritte"],
    ["a removed step", "DELETE /tasks/a1/steps/s1", () => { press("Teilschritte ändern"); press("Teilschritt 1 entfernen"); }, "Teilschritte"],
    ["a status", "PUT /tasks/a1/status", () => choose("Status", "In Arbeit"), "Status"],
  ])("asks when %s could not be saved", async (_, request, act, name) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { server } = open(card, { detail: steps(), failing: { [request]: broken } });
    server.delay = 30;
    await window_();
    await act();
    confirm.mockClear().mockReturnValue(false);
    press("Schließen");
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0]![0]).toContain(name);
    expect(await screen.findByRole("alert")).toHaveTextContent("Das ging nicht.");
  });

  it("asks when a change takes too long to wait for", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { server } = open(card, { detail: steps() });
    server.delay = 3000;
    await window_();
    fireEvent.click(box(/Anrufen/));
    press("Schließen");
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1), { timeout: 2800 });
    expect(confirm.mock.calls[0]![0]).toContain("Teilschritte");
  });

  it("does not forget a failed tick because a later one was saved", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { server } = open(card, { detail: steps(), failing: { "PUT /tasks/a1/steps/s1": broken } });
    server.delay = 30;
    await window_();
    fireEvent.click(box(/Anrufen/));
    fireEvent.click(box(/Mailen/));
    await waitFor(() => expect(server.detail.steps[1]!.done).toBe(true));
    expect(await screen.findByRole("alert")).toHaveTextContent("Das ging nicht.");
    press("Schließen");
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));

    server.failing = {};
    fireEvent.click(box(/Anrufen/));
    await waitFor(() => expect(server.detail.steps[0]!.done).toBe(true));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    press("Schließen");
    await closed();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("does not lose a status that waits behind another change", async () => {
    const { server } = open(card);
    server.delay = 60;
    await window_();
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    press("Aufgabe erledigt");
    press("Schließen");
    await closed();
    expect(server.detail.task).toMatchObject({ title: "Halle mieten", status: "done" });
  });
});

describe("without a connection", () => {
  const connect = (server: ReturnType<typeof open>["server"], online: boolean) => {
    server.offline = !online;
    act(() => onlineManager.setOnline(online));
  };
  afterEach(() => onlineManager.setOnline(true));
  const settled = () => waitFor(() => expect(screen.queryByText("Wird gespeichert …")).not.toBeInTheDocument());
  const steps = [step("s1", "Anrufen"), step("s2", "Mailen")];

  it("does not get stuck with two changes of a task whose office has a deputy", async () => {
    const { server } = open(card, { detail: detailOf({ office: { id: 7, name: "Jugendwart" }, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: { ...max, hasAccess: true }, stepsTotal: 2 }, { steps }) });
    await window_();
    await combobox("Zuständig");
    connect(server, false);
    await choose("Priorität", "Wichtig");
    fireEvent.click(box(/Anrufen/));
    expect(await screen.findAllByText(/nicht erreichbar/)).not.toHaveLength(0);
    await settled();
    expect(await combobox("Priorität")).toHaveTextContent("Wichtig");

    connect(server, true);
    press("Noch einmal versuchen");
    fireEvent.click(box(/Anrufen/));
    await waitFor(() => expect(server.detail).toMatchObject({ task: { priority: "important" }, steps: [{ done: true }, {}] }));
  });

  it("does not get stuck with a removed step and another change", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { server } = open(card, { detail: withSteps(...steps) });
    await window_();
    press("Teilschritte ändern");
    connect(server, false);
    press("Teilschritt 1 entfernen");
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    expect(await screen.findAllByText(/nicht erreichbar/)).not.toHaveLength(0);
    await settled();
    expect(title()).toHaveValue("Halle mieten");

    connect(server, true);
    press("Noch einmal versuchen");
    press("Teilschritt 1 entfernen");
    await waitFor(() => expect(server.detail).toMatchObject({ task: { title: "Halle mieten" }, steps: [{ id: "s2" }] }));
  });

  it("does not get stuck when the connection goes while the state is loaded after a refusal", async () => {
    const { server } = open(card, { retry: 2, failing: { "PUT /tasks/a1/status": { status: 404, code: "not_found" } } });
    await window_();
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (request, init) => {
      const response = await answer(request, init);
      if ((request as Request).url.endsWith("/status")) {
        // The reload still starts with a connection, and loses it.
        setTimeout(() => onlineManager.setOnline(false));
        server.offline = true;
      }
      return response;
    });
    await choose("Status", "In Arbeit");
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    expect(await screen.findByRole("button", { name: "Noch einmal versuchen" })).toBeInTheDocument();
    await settled();
    connect(server, true);
    press("Noch einmal versuchen");
    await waitFor(() => expect(server.detail.task.title).toBe("Halle mieten"));
  });
});

describe("a status that waits behind another change", () => {
  const renameAndFinish = () => {
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    press("Aufgabe erledigt");
  };

  it("does not replace the one somebody else has set meanwhile", async () => {
    const opened = open(card);
    await window_();
    meanwhile(opened, { status: "waiting", waitingFor: "Staffelleitung" });
    renameAndFinish();
    expect(await screen.findByText(/inzwischen jemand anderes geändert/)).toBeInTheDocument();
    expect(opened.server.detail.task).toMatchObject({ title: "Halle mieten", status: "waiting", waitingFor: "Staffelleitung" });
    // Now that it is on the screen, the same button counts.
    press("Aufgabe erledigt");
    await waitFor(() => expect(opened.server.detail.task.status).toBe("done"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("counts from the press on, even if the newer status is there before the button is released", async () => {
    const opened = open(card);
    await window_();
    meanwhile(opened, { status: "waiting", waitingFor: "Staffelleitung" });
    type(title(), "Halle mieten");
    fireEvent.pointerDown(screen.getByRole("button", { name: "Aufgabe erledigt" }));
    fireEvent.blur(title());
    await screen.findByText("Staffelleitung");
    press("Aufgabe erledigt");
    expect(await screen.findByText(/inzwischen jemand anderes geändert/)).toBeInTheDocument();
    expect(opened.server.detail.task.status).toBe("waiting");
    // The first press is used up, also for a click without one.
    press("Aufgabe erledigt");
    await waitFor(() => expect(opened.server.detail.task.status).toBe("done"));
  });

  it("is content if somebody else has set the same one", async () => {
    const opened = open(card);
    await window_();
    meanwhile(opened, { status: "done" });
    renameAndFinish();
    await waitFor(() => expect(opened.server.detail.task).toMatchObject({ title: "Halle mieten", status: "done" }));
    await saved();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("follows the own choices and ticks in front of it", async () => {
    const { server } = open(card, { detail: withSteps(step("s1", "Anrufen")) });
    server.delay = 30;
    await window_();
    await choose("Status", "Idee");
    await choose("Status", "Offen");
    fireEvent.click(box(/Anrufen/));
    press("Aufgabe erledigt");
    await waitFor(() => expect(server.detail.task.status).toBe("done"));
    await saved();
    expect(requests("PUT")).toHaveLength(4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("handing the task over", () => {
  const handOver = async () => {
    fireEvent.mouseDown(await within(screen.getByRole("region", { name: "Eckdaten" })).findByRole("combobox", { name: "Zuständig" }));
    fireEvent.click(await screen.findByRole("option", { name: "Zoe" }));
  };

  it("says that it can no longer be edited and puts the focus there", async () => {
    open(card, { onlyInCharge: true });
    await window_();
    (await combobox("Zuständig")).focus();
    await handOver();
    const notice = await screen.findByText(/Die Aufgabe ist übergeben/);
    expect(notice.closest("[role=alert]")).toBeInTheDocument();
    await waitFor(() => expect(notice.closest("[role=alert]")).toHaveFocus());
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("does not say so to who never could", async () => {
    open(card, { detail: detailOf({ canEdit: false }) });
    await window_();
    expect(screen.queryByText(/übergeben/)).not.toBeInTheDocument();
  });

  it("keeps a half-typed new step, a changed step and the description", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    open(card, { detail: withSteps(step("s1", "Anrufen"), step("s2", "Mailen")), onlyInCharge: true });
    await window_();
    type(description(), "Noch nicht fertig");
    type(screen.getByRole("textbox", { name: "Neuer Teilschritt" }), "Kuchen");
    press("Teilschritte ändern");
    type(screen.getByLabelText("Teilschritt 1"), "Vermieter anrufen");
    await handOver();
    await screen.findByText(/Die Aufgabe ist übergeben/);
    expect(description()).toHaveValue("Noch nicht fertig");
    expect(screen.getByRole("textbox", { name: "Neuer Teilschritt" })).toHaveValue("Kuchen");
    expect(screen.getByLabelText("Teilschritt 1")).toHaveValue("Vermieter anrufen");
    expect(screen.queryByLabelText("Teilschritt 2")).not.toBeInTheDocument();
    // Nothing that could not work any more.
    for (const name of ["Speichern", "Hinzufügen", "Teilschritte ändern", "Fertig"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    press("Schließen");
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    for (const name of ["Beschreibung", "Neuer Teilschritt", "Teilschritt 1"]) {
      expect(confirm.mock.calls[0]![0]).toContain(name);
    }
  });

  it("shows what was chosen after it and why it is not saved", async () => {
    const { server } = open(card, { onlyInCharge: true });
    server.delay = 30;
    await window_();
    await handOver();
    pick("2027-01-15");
    await choose("Priorität", "Wichtig");
    type(title(), "Halle mieten");
    fireEvent.blur(title());
    await waitFor(() => expect(screen.getAllByText("Das ging nicht.")).toHaveLength(3));
    expect(due()).toHaveValue("2027-01-15");
    expect(screen.getByRole("combobox", { name: "Priorität", hidden: true })).toHaveTextContent("Wichtig");
    expect(title()).toHaveValue("Halle mieten");
    expect(screen.queryByRole("button", { name: "Noch einmal versuchen" })).not.toBeInTheDocument();
    for (const button of screen.getAllByRole("button", { name: "Verwerfen" })) {
      fireEvent.click(button);
    }
    expect(within(screen.getByRole("dialog")).getByText("ohne Frist")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Titel" })).not.toBeInTheDocument();
  });

  it("shows that a status chosen after it is not saved", async () => {
    const { server } = open(card, { onlyInCharge: true });
    server.delay = 30;
    await window_();
    await handOver();
    await choose("Status", "In Arbeit");
    await screen.findByText(/Die Aufgabe ist übergeben/);
    expect(await screen.findByText("Das ging nicht.")).toBeInTheDocument();
  });

  it("keeps a text whose task is gone, so that it can be copied", async () => {
    const { server } = open(card);
    await window_();
    type(description(), "Noch nicht fertig");
    server.failing = { "PUT /tasks/a1": { status: 404, code: "not_found" }, "GET /tasks/a1": { status: 404, code: "not_found" } };
    press("Speichern");
    expect(await screen.findByText(/Diese Aufgabe gibt es nicht mehr/)).toBeInTheDocument();
    expect(description()).toHaveValue("Noch nicht fertig");
    expect(screen.queryByText(/übergeben/)).not.toBeInTheDocument();
  });

  it("shows nothing of a task that is gone if everything was saved", async () => {
    const { server, queryClient } = open(card);
    await window_();
    server.failing = { "GET /tasks/a1": { status: 404, code: "not_found" } };
    await act(() => queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { tenantId: "t1", taskId: "a1" } }) }));
    expect(await screen.findByText(/Diese Aufgabe gibt es nicht mehr/)).toBeInTheDocument();
    expect(screen.queryByText("Für das Turnier.")).not.toBeInTheDocument();
  });
});

describe("small things", () => {
  it("names only the office of a finished task", async () => {
    open(card, { detail: detailOf({ status: "done", office: { id: 7, name: "Jugendwart" }, officeInCharge: true, responsible: undefined }) });
    await window_();
    expect(await combobox("Zuständig")).toHaveTextContent("Jugendwart");
    expect(screen.queryByText(/Zoe|Max/)).not.toBeInTheDocument();
  });

  it("cannot take a description back that is on its way", async () => {
    const { server } = open(card);
    server.delay = 50;
    await window_();
    type(description(), "Für zwei Turniere.");
    press("Speichern");
    expect(await screen.findByText("Wird gespeichert …")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abbrechen" })).toBeDisabled();
    await saved();
  });

  it.each<[string, TaskOfficeOption["deputy"], TaskOfficeOption["deputy"]]>([["has just got", undefined, max], ["has just lost", max, undefined]])("does not store the deputy an office %s", async (_, before, after) => {
    const detail = (deputy: TaskOfficeOption["deputy"]) => detailOf({ office: { id: 8, name: "Kasse" }, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: deputy && { ...deputy, hasAccess: true } });
    const { server, queryClient } = open(card, { detail: detail(before) });
    server.offices = [jugendwart, { ...kasse, deputy: before }];
    await window_();
    await combobox("Zuständig");
    server.offices = [jugendwart, { ...kasse, deputy: after }];
    server.detail = detail(after);
    // Only one of the two has been loaded again.
    await act(() => queryClient.invalidateQueries({ queryKey: after ? getTaskQueryKey({ path: { tenantId: "t1", taskId: "a1" } }) : listTaskOfficesQueryKey({ path: { tenantId: "t1" }, query: { areaId: 1 } }) }));
    await choose("Priorität", "Wichtig");
    await saved();
    expect((await sent())[0]).toMatchObject({ officeId: 8 });
    expect((await sent())[0]).not.toHaveProperty("deputyId");
  });

  it("does not save the dates that pass by on a touch screen", async () => {
    open(card);
    await window_();
    fireEvent.pointerDown(due(), { pointerType: "touch" });
    type(due(), "2027-01-14");
    type(due(), "2027-01-15");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requests("PUT")).toHaveLength(0);
    fireEvent.blur(due());
    await saved();
    expect((await sent()).map((b) => b.dueDate)).toEqual(["2027-01-15"]);
  });

  it("puts the focus on the heading of the page if the card is not there any more", async () => {
    open(`${board}?frist=overdue`, { detail: detailOf({ dueDate: "2026-01-01" }) });
    const link = await screen.findByRole("link", { name: "Halle buchen" });
    link.focus();
    fireEvent.click(link);
    await window_();
    pick("2099-01-15");
    await saved();
    press("Schließen");
    await closed();
    await waitFor(() => expect(screen.queryByRole("link", { name: "Halle buchen" })).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });
});

describe("without the right to edit", () => {
  it("shows the same window without fields and takes comments", async () => {
    open(card, { detail: detailOf({ canEdit: false, dueDate: "2027-01-15", labels: [{ id: "l1", name: "Turnier" }] }) });
    const dialog = await window_();
    expect(within(dialog).getByRole("heading", { name: "Halle buchen" })).toBeInTheDocument();
    for (const text of ["Für das Turnier.", "15.01.2027", "Turnier", "Jugend", "Normal"]) {
      expect(within(dialog).getByText(text)).toBeInTheDocument();
    }
    expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole("textbox")).toEqual([within(dialog).getByRole("textbox", { name: "Dein Kommentar" })]);
    type(within(dialog).getByRole("textbox"), "Ich helfe.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kommentar senden" }));
    await waitFor(() => expect(requests("POST")).toHaveLength(1));
    expect(await requests("POST")[0]!.clone().json()).toEqual({ text: "Ich helfe." });
  });
});

describe("someone who manages all tasks without having the area", () => {
  // Offices of the core are only for people with the area.
  const manager = { areas: [], access: { grants: [granted("youth", "tasks.manage")] }, failing: { "GET /areas/1/offices": { status: 403, code: "forbidden" } } };

  it("hands a task of nobody to a person and to an office", async () => {
    open(card, { ...manager, detail: detailOf({ responsible: undefined }) });
    await window_();
    await choose("Zuständig", "Zoe");
    await saved();
    await choose("Zuständig", "Jugendwart");
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    expect((await sent()).map(({ responsibleId, officeId }) => ({ responsibleId, officeId }))).toEqual([{ responsibleId: 2 }, { officeId: 7 }]);
    expect(await combobox("Bereich")).toHaveTextContent("Jugend");
    expect(screen.queryByRole("alert")).not.toHaveTextContent("Das ging nicht.");
  });

  it("changes a task of an office with a deputy", async () => {
    open(card, { ...manager, detail: detailOf({ office: { id: 7, name: "Jugendwart" }, officeInCharge: true, responsible: { ...zoe, hasAccess: true }, deputy: { ...max, hasAccess: true } }) });
    await window_();
    await choose("Priorität", "Wichtig");
    await saved();
    expect(await sent()).toEqual([expect.objectContaining({ officeId: 7, priority: "important" })]);
  });
});

describe("a private task", () => {
  it("has neither area nor people and sends none", async () => {
    open("/privat?karte=p1.a1");
    const dialog = await window_();
    expect(within(dialog).getByText("Privat")).toBeInTheDocument();
    for (const name of ["Bereich", "Zuständig", "Vertretung"]) {
      expect(within(dialog).queryByRole("combobox", { name })).not.toBeInTheDocument();
      expect(within(dialog).queryByText(name)).not.toBeInTheDocument();
    }
    await choose("Priorität", "Wichtig");
    await saved();
    expect(await sent()).toEqual([{ title: "Halle buchen", description: "Für das Turnier.", priority: "important", version: 3 }]);
    expect(requests("GET").some((r) => /p1\/(areas|task-assignees|task-offices)/.test(r.url))).toBe(false);
  });
});
