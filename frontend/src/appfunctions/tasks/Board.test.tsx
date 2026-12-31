import { createTheme } from "@mui/material/styles";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Area, Me, Task, TaskColumn, TaskColumnInput, TaskColumnOrderInput, TaskDetail, Tenant, UpdateTaskStatusRequest } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { listTasksQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { dayFromToday } from "../../shared/calendarDay";
import { granted } from "../../test-grants";

const ada = { id: 1, displayName: "Ada" };
const zoe = { id: 2, displayName: "Zoe" };
const jugend: Area = { id: 1, version: 1, name: "Jugend", active: true };
const senioren: Area = { id: 2, version: 1, name: "Senioren", active: true };
const task = (title: string, change: Partial<Task> = {}): Task => ({
  id: title, version: 3, title, area: jugend, responsible: { ...ada, hasAccess: true }, priority: "normal", status: "open",
  stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, labels: [], ...change,
});
const detailOf = (t: Task): TaskDetail => ({ task: t, description: "", createdBy: ada, createdAt: "2026-12-01T10:00:00Z", comments: [], steps: [] });

const columnsWith = (...changed: TaskColumn[]): TaskColumn[] =>
  (["idea", "open", "in_progress", "waiting", "done"] as const).map((status) => changed.find((c) => c.status === status) ?? { status, version: 0 });

/** tasks are in the order of the board, own are those /api/my-tasks names, columns are all five in their order. */
type Server = { tasks: Task[]; areas: Area[]; own: Task[]; columns: TaskColumn[]; failing: Record<string, { status: number; code: string }> };

function open(search = "", { access = {}, ...given }: Partial<Server> & { access?: Partial<Tenant> } = {}) {
  const server: Server = { tasks: [task("Halle buchen")], areas: [jugend], own: [], columns: columnsWith(), failing: {}, ...given };
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth", "tasks.read", "tasks.create")], appFunctions: ["tasks"], ...access };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };

  const answer = async (request: Request, path: string): Promise<unknown> => {
    if (request.method === "PUT" && path.startsWith("/task-columns/")) {
      const { name, version } = (await request.clone().json()) as TaskColumnInput;
      const column = { status: path.split("/")[2] as TaskColumn["status"], name, version: version + 1 };
      server.columns = server.columns.map((c) => (c.status === column.status ? column : c));
      return column;
    }
    if (request.method === "PUT" && path === "/task-columns") {
      const { columns } = (await request.clone().json()) as TaskColumnOrderInput;
      server.columns = columns.map(({ status, version }) => ({ ...server.columns.find((c) => c.status === status)!, version: version + 1 }));
      return server.columns;
    }
    if (request.method === "PUT") {
      const { status, waitingFor, waitingWhat, place } = (await request.clone().json()) as UpdateTaskStatusRequest;
      const id = decodeURIComponent(path.split("/")[2]!);
      const before = server.tasks.find((t) => t.id === id)!;
      const same = before.status === status && before.waitingFor === waitingFor && before.waitingWhat === waitingWhat;
      const now = { ...before, version: before.version + (same ? 0 : 1), status, waitingFor, waitingWhat };
      const others = server.tasks.filter((t) => t.id !== id);
      const above = others.findIndex((t) => t.id === place?.after && t.status === status);
      server.tasks = place?.after ? others.toSpliced(above < 0 ? others.length : above + 1, 0, now) : [now, ...others];
      return detailOf(now);
    }
    if (request.method === "POST") {
      const { title, status = "open" } = (await request.clone().json()) as Task;
      const created = task(title, { version: 1, status });
      server.tasks = [...server.tasks, created];
      return detailOf(created);
    }
    return { "/api/auth/me": me, "/api/my-tasks": server.own.map((t) => ({ id: t.id, task: t, ownSteps: [] })), "/areas": server.areas, "/tasks": server.tasks, "/task-columns": server.columns, [`/tasks/${encodeURIComponent(server.tasks[0]?.id ?? "")}`]: server.tasks[0] && detailOf(server.tasks[0]) }[path] ?? [];
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname.replace("/api/tenants/t1", "");
      const failure = server.failing[`${request.method} ${path}`];
      const body = failure ? { code: failure.code, message: "Das ging nicht." } : await answer(request, path);
      return new Response(JSON.stringify(body), { status: failure?.status ?? 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [`/vereine/t1/aufgaben${search}`] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, server, queryClient };
}

const requests = (method: string) => vi.mocked(fetch).mock.calls.map(([input]) => input as Request).filter((r) => r.method === method);
const sent = async (method: string) => requests(method).at(-1)?.clone().json();
const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name} \\d+$`) });
const card = async (title: string) => (await screen.findByRole("link", { name: title })).closest("li")!;
const titlesIn = (name: string) => within(column(name)).queryAllByRole("link").map((l) => l.textContent);
const shownMessage = () => screen.getByRole("status").querySelector<HTMLElement>(".MuiSnackbar-root")!;
const menuButton = (title: string) => screen.getByRole("button", { name: `„${title}“ verschieben` });
const chooseIn = async (title: string, item: string) => {
  await card(title);
  menuButton(title).focus();
  fireEvent.click(menuButton(title));
  const entry = await screen.findByRole("menuitem", { name: item });
  entry.focus();
  fireEvent.keyDown(entry, { key: "Enter" });
};
const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: "" };
/** Starts to drag and stays over the column at that height. */
const dragTo = async (title: string, to: string, y = 0) => {
  const source = await card(title);
  fireEvent.dragStart(source, { dataTransfer });
  const over = createEvent.dragOver(column(to), { dataTransfer });
  // jsdom has no DragEvent.
  Object.defineProperty(over, "clientY", { value: y });
  fireEvent(column(to), over);
  return { source, allowed: over.defaultPrevented };
};
const drag = async (title: string, to: string, y?: number) => {
  const { source, allowed } = await dragTo(title, to, y);
  if (allowed) {
    fireEvent.drop(column(to), { dataTransfer });
  }
  fireEvent.dragEnd(source, { dataTransfer });
};
/** Every card is 40 px high, the first one starts at 0, the next one at 50. Columns are 200 px wide and start at 0, 250 and so on. */
const layOut = () =>
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const at = this.parentElement ? [...this.parentElement.children].indexOf(this) : 0;
    return new DOMRect(this.tagName === "SECTION" ? at * 250 : 0, this.tagName === "LI" ? at * 50 : 0, 200, 40);
  });
const rowsIn = (name: string) => [...column(name).querySelectorAll("li")].map((li) => (li.getAttribute("aria-hidden") ? "gap" : within(li).getByRole("link").textContent));
const columnMenu = (name: string) => screen.getByRole("button", { name: `Spalte „${name}“ ändern` });
const chooseForColumn = (name: string, item: string) => {
  columnMenu(name).focus();
  fireEvent.click(columnMenu(name));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
/** Changes get their answer only when the returned function is called with a part of their address. */
const holdChanges = (heldMethod = "PUT") => {
  const answer = vi.mocked(fetch).getMockImplementation()!;
  const held = new Map<string, () => void>();
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const { method, url } = input as Request;
    if (method === heldMethod) {
      await new Promise<void>((resolve) => held.set(url, resolve));
    }
    return answer(input, init);
  });
  return (part: string) => [...held].find(([url]) => url.includes(part))![1]();
};
const reload = (queryClient: QueryClient) => act(() => queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId: "t1" } }) }));
const filter = (label: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: option }));
};
const beNarrow = () => {
  const listeners = { addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: true, media, ...listeners }));
};

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("columns", () => {
  it("shows the status as fixed columns with their number of tasks", async () => {
    open("", {
      tasks: [task("Halle buchen"), task("Netze"), task("Sommerfest", { status: "idea" }), task("Plakat", { status: "done" }), task("Alt", { status: "discarded" })],
    });
    await card("Halle buchen");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).filter((t) => t !== "Verein")).toEqual(["Idee 1", "Offen 2", "In Arbeit 0", "Wartet auf 0", "Erledigt 1"]);
    expect(titlesIn("Offen")).toEqual(["Halle buchen", "Netze"]);
    expect(screen.queryByText("Alt")).not.toBeInTheDocument();
    expect(requests("GET").some((r) => r.url.includes(`closedSince=${dayFromToday(-30)}`))).toBe(true);
  });

  it("puts on a card what matters and leaves out what is missing", async () => {
    const labels = ["Halle", "Presse", "Turnier", "Zelt"].map((name) => ({ id: name, name }));
    open("", {
      tasks: [
        task("Voll", { dueDate: dayFromToday(1), priority: "important", labels, stepsDone: 2, stepsTotal: 5, status: "waiting", waitingFor: "Gemeinde", comments: 2, office: { id: 7, name: "Kasse" }, officeInCharge: true, deputy: { ...zoe, hasAccess: false } }),
        task("Leer", { responsible: undefined }),
      ],
    });
    const full = await card("Voll");
    for (const text of ["Ada", "Zoe (Vertretung, kein Zugang)", "Kasse", "morgen fällig", "Wichtig", "Turnier", "+1", "2/5 Schritte", "2 Kommentare", "wartet auf Gemeinde"]) {
      expect(full).toHaveTextContent(text);
    }
    expect((await card("Leer")).textContent).toBe("LeerNiemand zuständig");
    expect(screen.getByRole("link", { name: "Voll" })).toHaveAttribute("href", "/vereine/t1/aufgaben?karte=t1.Voll");
  });

  it("shortens due dates for the eyes and spells them out for screen readers", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T10:00:00Z") });
    open("", {
      tasks: [
        task("Bald", { dueDate: "2027-01-14" }), task("Übermorgen", { dueDate: "2027-01-07" }), task("Fern", { dueDate: "2027-09-02" }),
        task("Heute", { dueDate: "2027-01-05" }), task("Spät", { dueDate: "2027-01-03" }), task("Fertig", { dueDate: "2026-12-28", status: "done" }),
      ],
    });
    const due = async (title: string) => {
      const [seen, read] = (await card(title)).querySelectorAll("[data-due] > *");
      return [seen?.getAttribute("aria-hidden") && seen.textContent, read?.textContent];
    };
    expect(await due("Bald")).toEqual(["Do 14.01.", "fällig am 14.01.2027"]);
    expect(await due("Übermorgen")).toEqual(["Do 07.01.", "in 2 Tagen fällig"]);
    expect(await due("Fern")).toEqual(["Do 02.09.2027", "fällig am 02.09.2027"]);
    expect(await due("Fertig")).toEqual(["Mo 28.12.", "Frist war 28.12.2026"]);
    expect(await card("Heute")).toHaveTextContent("heute fällig");
    expect(await card("Spät")).toHaveTextContent("seit 2 Tagen überfällig");
  });

  it("leads from finished tasks to older ones in the list and keeps the filters", async () => {
    const { router } = open("?bereich=1");
    await card("Halle buchen");
    expect(screen.getByText(/letzten 30 Tage/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Ältere in der Liste" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ ansicht: "liste", bereich: 1, status: "done" }));
  });
});

describe("moving", () => {
  it("saves the new status when a card is dropped on another column", async () => {
    open();
    await drag("Halle buchen", "In Arbeit");
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Halle buchen"]));
    expect(await sent("PUT")).toEqual({ status: "in_progress", version: 3, place: {} });
    expect(requests("PUT")[0]!.url).toContain("/api/tenants/t1/tasks/Halle%20buchen/status");
  });

  it("sends nothing when a card is dropped where it was", async () => {
    open();
    await drag("Halle buchen", "Offen");
    expect(requests("PUT")).toHaveLength(0);
  });

  it("asks who owes something and leaves the card in place when cancelled", async () => {
    open();
    await drag("Halle buchen", "Wartet auf");
    expect(await screen.findByLabelText(/Auf wen wartest du/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(requests("PUT")).toHaveLength(0);
    expect(titlesIn("Offen")).toEqual(["Halle buchen"]);
  });

  it("moves by menu, says so and keeps the focus on the card", async () => {
    open();
    await chooseIn("Halle buchen", "Verschieben nach In Arbeit");
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Halle buchen"]));
    expect(await sent("PUT")).toEqual({ status: "in_progress", version: 3 });
    // One text for the eyes and for screen readers, so that it is not read twice.
    const message = shownMessage();
    expect(message).toBeVisible();
    expect(message).toHaveTextContent(/^„Halle buchen“ ist jetzt in „In Arbeit“\.$/);
    // Never over the window of a card.
    expect(Number(getComputedStyle(message).zIndex)).toBeLessThan(createTheme().zIndex.modal);
    // Where the card went is not in the part that a narrow window cuts.
    expect(within(message).getByText("„Halle buchen“")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(menuButton("Halle buchen")).toHaveFocus());
  });

  it("keeps the focus on the card after the dialog", async () => {
    open();
    await chooseIn("Halle buchen", "Verschieben nach Wartet auf");
    fireEvent.change(await screen.findByLabelText(/Auf wen wartest du/), { target: { value: "Gemeinde" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(titlesIn("Wartet auf")).toEqual(["Halle buchen"]));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(menuButton("Halle buchen")).toHaveFocus());
  });

  it("offers all other columns and discarding, which asks first", async () => {
    open();
    await card("Halle buchen");
    menuButton("Halle buchen").focus();
    fireEvent.click(menuButton("Halle buchen"));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Nach oben", "Nach unten", "Verschieben nach Idee", "Verschieben nach In Arbeit", "Verschieben nach Wartet auf", "Verschieben nach Erledigt", "Verwerfen",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Verwerfen" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Verwerfen" }));
    await waitFor(() => expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument());
    expect(await sent("PUT")).toEqual({ status: "discarded", version: 3 });
    expect(column("Offen")).toHaveFocus();
  });

  it("cannot cancel a change that is on its way", async () => {
    open("", { tasks: [task("Halle buchen", { stepsTotal: 2, stepsDone: 1 })] });
    await chooseIn("Halle buchen", "Verschieben nach Erledigt");
    const finish = holdChanges();
    fireEvent.click(await screen.findByRole("button", { name: "Trotzdem abschließen" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Abbrechen" })).toBeDisabled());
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => finish("/status"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("asks before finishing with open steps", async () => {
    open("", { tasks: [task("Halle buchen", { stepsDone: 1, stepsTotal: 2 })] });
    await drag("Halle buchen", "Erledigt");
    expect(await screen.findByText("Ein Teilschritt ist noch offen.")).toBeInTheDocument();
    expect(requests("PUT")).toHaveLength(0);
  });

  it("offers neither menu nor dragging without the right to edit", async () => {
    open("", { tasks: [task("Halle buchen"), task("Fremd", { canEdit: false })] });
    expect(await card("Halle buchen")).toHaveAttribute("draggable", "true");
    expect(await card("Fremd")).not.toHaveAttribute("draggable", "true");
    expect(screen.queryByRole("button", { name: "„Fremd“ verschieben" })).not.toBeInTheDocument();
  });

  it("shows the card where someone else has put it", async () => {
    const { server } = open("", { failing: { "PUT /tasks/Halle%20buchen/status": { status: 409, code: "outdated" } } });
    await card("Halle buchen");
    server.tasks = [task("Halle buchen", { version: 4, status: "done" })];
    await chooseIn("Halle buchen", "Verschieben nach In Arbeit");
    expect(await screen.findByRole("alert")).toHaveTextContent("„Halle buchen“ wurde nicht verschoben. Jemand anderes hat die Aufgabe inzwischen geändert.");
    await waitFor(() => expect(titlesIn("Erledigt")).toEqual(["Halle buchen"]));
    expect(titlesIn("In Arbeit")).toEqual([]);
  });

  it("names the card that could not be moved and the reason", async () => {
    open("", { failing: { "PUT /tasks/Halle%20buchen/status": { status: 500, code: "internal" } } });
    await drag("Halle buchen", "In Arbeit");
    expect(await screen.findByRole("alert")).toHaveTextContent("„Halle buchen“ wurde nicht verschoben. Das ging nicht.");
    expect(titlesIn("Offen")).toEqual(["Halle buchen"]);
    await waitFor(() => expect(menuButton("Halle buchen")).toHaveAttribute("aria-disabled", "false"));
  });

  it("does not move a card again while it is on its way, even if another one follows", async () => {
    open("", { tasks: [task("Halle buchen"), task("Netze")] });
    await card("Halle buchen");
    const finish = holdChanges();
    await drag("Halle buchen", "In Arbeit");
    await drag("Netze", "In Arbeit");
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    for (const title of ["Halle buchen", "Netze"]) {
      expect(menuButton(title)).toHaveAttribute("aria-disabled", "true");
      expect(await card(title)).not.toHaveAttribute("draggable", "true");
    }
    fireEvent.click(menuButton("Halle buchen"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    act(() => finish("/Netze/"));
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Netze"]));
    await waitFor(() => expect(menuButton("Netze")).toHaveAttribute("aria-disabled", "false"));
    expect(menuButton("Halle buchen")).toHaveAttribute("aria-disabled", "true");
    act(() => finish("/Halle%20buchen/"));
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Halle buchen", "Netze"]));
    await waitFor(() => expect(menuButton("Halle buchen")).toHaveAttribute("aria-disabled", "false"));
  });

  it.each(["link", "text"])("does not take a %s dragged out of a card for the card", async (what) => {
    open();
    const link = within(await card("Halle buchen")).getByRole("link");
    fireEvent.dragStart(what === "link" ? link : link.firstChild!, { dataTransfer });
    expect(fireEvent.dragOver(column("In Arbeit"), { dataTransfer })).toBe(true);
    fireEvent.drop(column("In Arbeit"), { dataTransfer });
    expect(column("In Arbeit").querySelectorAll("li")).toHaveLength(0);
    expect(requests("PUT")).toHaveLength(0);
  });

  it("does not pull the focus back to a card that was left", async () => {
    const { server, queryClient } = open();
    const link = within(await card("Halle buchen")).getByRole("link");
    act(() => link.focus());
    act(() => link.blur());
    server.tasks = [task("Halle buchen", { version: 4, status: "done" })];
    await reload(queryClient);
    await waitFor(() => expect(titlesIn("Erledigt")).toEqual(["Halle buchen"]));
    expect(document.body).toHaveFocus();
  });

  it.each([
    ["moves", [task("Halle buchen", { version: 4, status: "done" })]],
    ["disappears", []],
  ])("stops dragging when the card %s meanwhile", async (_, now) => {
    const { server, queryClient } = open();
    await dragTo("Halle buchen", "In Arbeit");
    expect(column("In Arbeit").querySelectorAll("li")).toHaveLength(1);
    server.tasks = now;
    await reload(queryClient);
    await waitFor(() => expect(titlesIn("Offen")).toEqual([]));
    expect(column("In Arbeit").querySelectorAll("li")).toHaveLength(0);
    server.tasks = [task("Halle buchen", { version: 5 })];
    await reload(queryClient);
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["Halle buchen"]));
    expect(await card("Halle buchen")).toHaveStyle({ opacity: "1" });
  });
});

describe("sorting", () => {
  const three = [task("A"), task("B"), task("C"), task("D", { status: "in_progress" }), task("E", { status: "in_progress" })];

  it("shows the board in its own order and the list by due date", async () => {
    open("", { tasks: three });
    await card("A");
    const orders = () => requests("GET").filter((r) => r.url.includes("/tasks?")).map((r) => new URL(r.url).searchParams.get("order"));
    expect(orders()).toEqual(["position"]);
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    await waitFor(() => expect(orders()).toEqual(["position", null]));
  });

  it.each([
    ["C", "Offen", 10, {}, ["C", "A", "B"]],
    ["C", "Offen", 30, { after: "A" }, ["A", "C", "B"]],
    ["A", "Offen", 130, { after: "C" }, ["B", "C", "A"]],
    ["A", "In Arbeit", 10, {}, ["A", "D", "E"]],
    ["A", "In Arbeit", 30, { after: "D" }, ["D", "A", "E"]],
    ["A", "In Arbeit", 300, { after: "E" }, ["D", "E", "A"]],
    ["A", "Idee", 300, {}, ["A"]],
  ])("puts %s in „%s“ at %i px where it was dropped", async (title, to, y, place, order) => {
    layOut();
    open("", { tasks: three });
    await drag(title, to, y);
    await waitFor(() => expect(titlesIn(to)).toEqual(order));
    expect(requests("PUT")).toHaveLength(1);
    expect(await sent("PUT")).toEqual({ status: { Offen: "open", "In Arbeit": "in_progress", Idee: "idea" }[to], version: 3, place });
  });

  it.each([30, 70, 110])("sends nothing when a card is dropped at its own place (%i px)", async (y) => {
    layOut();
    open("", { tasks: three });
    const { source, allowed } = await dragTo("B", "Offen", y);
    expect(allowed).toBe(true);
    expect(rowsIn("Offen")).toEqual(["A", "B", "C"]);
    fireEvent.drop(column("Offen"), { dataTransfer });
    fireEvent.dragEnd(source, { dataTransfer });
    expect(requests("PUT")).toHaveLength(0);
  });

  it("shows a gap where the card will land", async () => {
    layOut();
    open("", { tasks: three });
    const { source } = await dragTo("A", "In Arbeit", 30);
    expect(rowsIn("In Arbeit")).toEqual(["D", "gap", "E"]);
    expect(screen.queryByRole("button", { name: "„A“ verschieben" })).not.toBeInTheDocument();
    await dragTo("A", "Offen", 130);
    expect(rowsIn("In Arbeit")).toEqual(["D", "E"]);
    expect(rowsIn("Offen")).toEqual(["A", "B", "C", "gap"]);
    fireEvent.dragEnd(source, { dataTransfer });
    expect(rowsIn("Offen")).toEqual(["A", "B", "C"]);
  });

  it("goes by the visible cards while a filter is active", async () => {
    layOut();
    const hidden = { responsible: { ...zoe, hasAccess: true } };
    const { server } = open("?person=2", { tasks: [task("Fremd"), task("A", hidden), task("Auch fremd"), task("B", hidden), task("C", hidden)] });
    await drag("C", "Offen", 30);
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["A", "C", "B"]));
    expect(await sent("PUT")).toMatchObject({ place: { after: "A" } });
    expect(server.tasks.map((t) => t.title)).toEqual(["Fremd", "A", "C", "Auch fremd", "B"]);
    await drag("B", "Offen", 0);
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["B", "A", "C"]));
    expect((await sent("PUT")).place).toEqual({});
  });

  it("shows the card at its new place with the answer and keeps it there when the list is loaded", async () => {
    layOut();
    open("", { tasks: three });
    await card("A");
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let load = () => {};
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if ((input as Request).method === "GET") {
        await new Promise<void>((resolve) => (load = resolve));
      }
      return answer(input, init);
    });
    await drag("A", "Offen", 130);
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["B", "C", "A"]));
    expect(requests("GET").filter((r) => r.url.includes("/tasks?"))).toHaveLength(2);
    await act(async () => load());
    expect(titlesIn("Offen")).toEqual(["B", "C", "A"]);
  });

  it("leaves the card at its old place when saving fails", async () => {
    layOut();
    open("", { tasks: three, failing: { "PUT /tasks/A/status": { status: 500, code: "internal" } } });
    await drag("A", "Offen", 130);
    expect(await screen.findByRole("alert")).toHaveTextContent("„A“ wurde nicht verschoben. Das ging nicht.");
    expect(titlesIn("Offen")).toEqual(["A", "B", "C"]);
  });

  it("keeps what a card waits for and asks nothing while sorting", async () => {
    layOut();
    const waiting = { status: "waiting" as const, waitingFor: "Gemeinde", waitingWhat: "Bescheid" };
    open("", { tasks: [task("A", waiting), task("B", waiting)] });
    await drag("B", "Wartet auf", 10);
    await waitFor(() => expect(titlesIn("Wartet auf")).toEqual(["B", "A"]));
    expect(await sent("PUT")).toEqual({ ...waiting, version: 3, place: {} });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not ask about open steps of a finished task while sorting", async () => {
    layOut();
    const finished = { status: "done" as const, stepsDone: 1, stepsTotal: 2 };
    open("", { tasks: [task("A", finished), task("B", finished)] });
    await drag("A", "Erledigt", 80);
    await waitFor(() => expect(titlesIn("Erledigt")).toEqual(["B", "A"]));
  });

  it("puts a card where it was dropped even if it has to ask first", async () => {
    layOut();
    open("", { tasks: [task("A"), task("B", { status: "waiting", waitingFor: "Gemeinde" })] });
    await drag("A", "Wartet auf", 30);
    fireEvent.change(await screen.findByLabelText(/Auf wen wartest du/), { target: { value: "Verband" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(titlesIn("Wartet auf")).toEqual(["B", "A"]));
    expect(await sent("PUT")).toEqual({ status: "waiting", waitingFor: "Verband", version: 3, place: { after: "B" } });
  });

  it("sorts by menu, says the new place and keeps the focus on the card", async () => {
    open("", { tasks: three });
    await chooseIn("A", "Nach unten");
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["B", "A", "C"]));
    expect((await sent("PUT")).place).toEqual({ after: "B" });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("„A“ ist jetzt an Stelle 2 von 3 in „Offen“."));
    await waitFor(() => expect(menuButton("A")).toHaveFocus());

    await chooseIn("C", "Nach oben");
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["B", "C", "A"]));
    expect((await sent("PUT")).place).toEqual({ after: "B" });
    await chooseIn("C", "Nach oben");
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["C", "B", "A"]));
    expect((await sent("PUT")).place).toEqual({});
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("„C“ ist jetzt an Stelle 1 von 3 in „Offen“."));
    await waitFor(() => expect(menuButton("C")).toHaveFocus());
  });

  it.each([
    ["C", 30, {}],
    ["C", 80, "its own place"],
    ["D", 30, {}],
    ["D", 130, { after: "B" }],
  ])("puts %s at %i px next to cards that stay, not to one that is just leaving", async (title, y, place) => {
    layOut();
    open("", { tasks: [task("A"), task("B"), task("X"), task("C"), task("D", { status: "in_progress" })] });
    await card("A");
    holdChanges();
    await drag("A", "Idee");
    await drag("X", "Idee");
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    await drag(title, "Offen", y);
    // Time for a request that should not be there.
    await act(async () => {});
    const third = requests("PUT")[2];
    expect(third ? (await third.clone().json()).place : "its own place").toEqual(place);
  });

  it("goes by menu past cards that are just leaving", async () => {
    open("", { tasks: [task("A"), task("B"), task("X"), task("C"), task("D")] });
    await card("A");
    const finish = holdChanges();
    await drag("X", "Idee", 0);
    await chooseIn("B", "Nach unten");
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    expect((await sent("PUT")).place).toEqual({ after: "C" });
    act(() => finish("/B/"));
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["A", "X", "C", "B", "D"]));
    await chooseIn("C", "Nach oben");
    await waitFor(() => expect(requests("PUT")).toHaveLength(3));
    expect((await sent("PUT")).place).toEqual({});
  });

  it("does not offer to go beyond the ends", async () => {
    open("", { tasks: [task("A"), task("B")] });
    await card("A");
    const blocked = (title: string) => {
      fireEvent.click(menuButton(title));
      const names = screen.getAllByRole("menuitem").filter((i) => i.getAttribute("aria-disabled") === "true").map((i) => i.textContent);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      return names;
    };
    expect(blocked("A")).toEqual(["Nach oben"]);
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(blocked("B")).toEqual(["Nach unten"]);
  });

  it("does not announce what others have sorted", async () => {
    const { server, queryClient } = open("", { tasks: three });
    await card("A");
    act(() => menuButton("A").focus());
    server.tasks = [three[1]!, three[0]!, three[2]!];
    await reload(queryClient);
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["B", "A", "C"]));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("column names", () => {
  const labels = { grants: [granted("youth", "tasks.read", "tasks.create", "tasks.labels")] };
  const todo: TaskColumn = { status: "open", name: "Zu tun", version: 4 };
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^Name der Spalte/ });
  const edit = async (name: string) => {
    fireEvent.click(await screen.findByRole("button", { name }));
    return field();
  };
  const press = (key: string) => fireEvent.keyDown(field(), { key });

  it("shows the names of the club on the board", async () => {
    open("", { tasks: [task("Halle buchen", { status: "idea" })], columns: columnsWith(todo) });
    await chooseIn("Halle buchen", "Verschieben nach Zu tun");
    await waitFor(() => expect(titlesIn("Zu tun")).toEqual(["Halle buchen"]));
    expect(screen.getByRole("status")).toHaveTextContent("„Halle buchen“ ist jetzt in „Zu tun“.");
    expect(screen.getByRole("button", { name: "Aufgabe hinzufügen in „Zu tun“" })).toBeInTheDocument();
    expect(screen.queryByText("Offen")).not.toBeInTheDocument();
  });

  it("shows them in the list, its filter and the task", async () => {
    const { router } = open("?ansicht=liste", { columns: columnsWith(todo) });
    expect(within(await screen.findByRole("link", { name: /Halle buchen/ })).getByText("Zu tun")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Status" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Nicht abgeschlossen", "Idee", "Zu tun", "In Arbeit", "Wartet auf", "Erledigt", "Verworfen", "Alle, auch abgeschlossene"]);
    fireEvent.click(screen.getByRole("option", { name: "Zu tun" }));
    await act(() => router.navigate({ to: "/vereine/$tenantId/aufgaben/$taskId", params: { tenantId: "t1", taskId: "Halle buchen" } }));
    expect(await screen.findByRole("combobox", { name: "Status" })).toHaveTextContent("Zu tun");
  });

  it("shows them on the tabs of narrow windows", async () => {
    beNarrow();
    open("", { columns: columnsWith(todo) });
    await card("Halle buchen");
    expect(screen.getByRole("tab", { name: "Zu tun 1" })).toHaveTextContent("1Zu tun");
    expect(screen.queryByRole("button", { name: "Zu tun" })).not.toBeInTheDocument();
  });

  it("never shows the standard names first", async () => {
    open("", { columns: columnsWith(todo) });
    await screen.findByRole("heading", { level: 1 });
    const seen = new Set<string>();
    await waitFor(() => {
      for (const region of screen.queryAllByRole("heading", { level: 2 })) {
        seen.add(region.textContent);
      }
      expect(titlesIn("Zu tun")).toEqual(["Halle buchen"]);
    });
    expect([...seen].filter((t) => t.startsWith("Offen"))).toEqual([]);
  });

  it("renames a column in place with a click and Enter", async () => {
    open("", { access: labels });
    const input = await edit("Offen");
    expect(input).toHaveFocus();
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["Offen", 0, 5]);
    fireEvent.change(input, { target: { value: " Zu tun " } });
    press("Enter");
    await waitFor(() => expect(screen.getByRole("button", { name: "Zu tun" })).toHaveFocus());
    expect(titlesIn("Zu tun")).toEqual(["Halle buchen"]);
    expect(requests("PUT").map((r) => new URL(r.url).pathname)).toEqual(["/api/tenants/t1/task-columns/open"]);
    expect(await sent("PUT")).toEqual({ name: "Zu tun", version: 0 });

    fireEvent.change(await edit("Zu tun"), { target: { value: "Demnächst" } });
    press("Enter");
    await screen.findByRole("button", { name: "Demnächst" });
    expect(await sent("PUT")).toEqual({ name: "Demnächst", version: 1 });
  });

  it("saves when the field is left, without pulling the focus back", async () => {
    open("", { access: labels });
    fireEvent.change(await edit("Offen"), { target: { value: "Zu tun" } });
    act(() => screen.getByRole("link", { name: "Halle buchen" }).focus());
    await screen.findByRole("button", { name: "Zu tun" });
    expect(requests("PUT")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Halle buchen" })).toHaveFocus();
  });

  it("keeps the name with Escape and sends nothing if it is the same", async () => {
    open("", { access: labels });
    fireEvent.change(await edit("Offen"), { target: { value: "Zu tun" } });
    press("Escape");
    expect(screen.getByRole("button", { name: "Offen" })).toHaveFocus();
    await edit("Offen");
    press("Enter");
    expect(screen.getByRole("button", { name: "Offen" })).toHaveFocus();
    fireEvent.change(await edit("Offen"), { target: { value: "  " } });
    press("Enter");
    expect(screen.getByRole("button", { name: "Offen" })).toHaveFocus();
    expect(requests("PUT")).toHaveLength(0);
  });

  it("returns to the standard name when it is emptied", async () => {
    open("", { access: labels, columns: columnsWith(todo) });
    fireEvent.change(await edit("Zu tun"), { target: { value: "" } });
    expect(field()).toHaveAttribute("placeholder", "Offen");
    press("Enter");
    await screen.findByRole("button", { name: "Offen" });
    expect(await sent("PUT")).toEqual({ name: "Offen", version: 4 });
  });

  it("says that somebody else was faster and replaces the name only on purpose", async () => {
    const { server } = open("", { access: labels, columns: columnsWith(todo), failing: { "PUT /task-columns/open": { status: 409, code: "outdated" } } });
    fireEvent.change(await edit("Zu tun"), { target: { value: "Anstehend" } });
    server.columns = columnsWith({ ...todo, name: "Demnächst", version: 5 });
    press("Enter");
    expect(await screen.findByRole("alert")).toHaveTextContent("Inzwischen heißt die Spalte „Demnächst“.");
    expect(field()).toHaveValue("Anstehend");
    server.failing = {};
    press("Enter");
    await screen.findByRole("button", { name: "Anstehend" });
    expect(await sent("PUT")).toEqual({ name: "Anstehend", version: 5 });
  });

  it("keeps the name of the other one when the field is left after a conflict", async () => {
    const { server } = open("", { access: labels, columns: columnsWith(todo), failing: { "PUT /task-columns/open": { status: 409, code: "outdated" } } });
    fireEvent.change(await edit("Zu tun"), { target: { value: "Anstehend" } });
    server.columns = columnsWith({ ...todo, name: "Demnächst", version: 5 });
    press("Enter");
    await screen.findByRole("alert");
    act(() => field().blur());
    expect(screen.getByRole("button", { name: "Demnächst" })).toBeInTheDocument();
    expect(requests("PUT")).toHaveLength(1);
  });

  it("saves the name anyway when only the order of the columns has changed meanwhile", async () => {
    const { server } = open("", { access: labels, columns: columnsWith(todo) });
    fireEvent.change(await edit("Zu tun"), { target: { value: "Anstehend" } });
    server.columns = columnsWith({ ...todo, version: 5 }).toReversed();
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      (input as Request).method === "PUT" && ((await (input as Request).clone().json()) as TaskColumnInput).version !== 5
        ? new Response(JSON.stringify({ code: "outdated", message: "Inzwischen geändert." }), { status: 409, headers: { "Content-Type": "application/json" } })
        : answer(input, init),
    );
    press("Enter");
    await waitFor(() => expect(screen.getByRole("button", { name: "Anstehend" })).toHaveFocus());
    expect(requests("PUT")).toHaveLength(2);
    expect(await sent("PUT")).toEqual({ name: "Anstehend", version: 5 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    [500, "internal", "Das ging nicht."],
    [409, "outdated", "Jemand anderes hat die Spalten inzwischen geändert."],
  ])("says that a name was not saved even if its tab was left (%i)", async (status, code, reason) => {
    beNarrow();
    const { server } = open("", { access: labels, failing: { "PUT /task-columns/open": { status, code } } });
    await card("Halle buchen");
    const finish = holdChanges();
    chooseForColumn("Offen", "Umbenennen");
    fireEvent.change(field(), { target: { value: "Zu tun" } });
    act(() => screen.getByRole("tab", { name: "Idee 0" }).focus());
    fireEvent.click(screen.getByRole("tab", { name: "Idee 0" }));
    await waitFor(() => expect(columnMenu("Idee")).toBeInTheDocument());
    server.columns = columnsWith({ ...todo, name: "Demnächst" });
    await act(async () => finish("/open"));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Die Spalte „${code === "outdated" ? "Demnächst" : "Offen"}“ wurde nicht umbenannt. ${reason}`);

    chooseForColumn("Idee", "Umbenennen");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["Enter", " "])("opens the field with the key „%s“", async (key) => {
    open("", { access: labels });
    const name = await screen.findByRole("button", { name: "Offen" });
    // Firefox drags nothing that starts on a real button.
    expect(name.tagName).toBe("SPAN");
    expect(name).toHaveAttribute("tabindex", "0");
    act(() => name.focus());
    fireEvent.keyDown(name, { key });
    fireEvent.keyUp(name, { key });
    expect(field()).toHaveFocus();
    press("Escape");
    expect(screen.getByRole("button", { name: "Offen" })).toHaveFocus();
  });

  it("keeps the typed name when saving fails", async () => {
    open("", { access: labels, failing: { "PUT /task-columns/open": { status: 500, code: "internal" } } });
    fireEvent.change(await edit("Offen"), { target: { value: "Zu tun" } });
    press("Enter");
    expect(await screen.findByRole("alert")).toHaveTextContent("Nicht gespeichert. Das ging nicht.");
    expect(field()).toHaveValue("Zu tun");
  });

  it.each([
    ["Offen", ""],
    ["Wartet auf", /Nur der Name ändert sich.*auf wen/],
    ["Erledigt", "Nur der Name ändert sich. Karten hier gelten weiter als erledigt."],
  ])("explains while renaming „%s“ what stays", async (name, hint) => {
    open("", { access: labels });
    expect(await edit(name)).toHaveAccessibleDescription(hint);
  });

  it("offers it only to who may manage labels", async () => {
    open();
    await card("Halle buchen");
    expect(screen.getByRole("heading", { name: "Offen 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Offen" })).not.toBeInTheDocument();
  });

  it("renames the shown column in narrow windows by its menu", async () => {
    beNarrow();
    open("", { access: labels });
    await card("Halle buchen");
    expect(screen.queryByRole("button", { name: "Offen" })).not.toBeInTheDocument();
    chooseForColumn("Offen", "Umbenennen");
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: "Zu tun" } });
    press("Enter");
    expect(await screen.findByRole("tab", { name: "Zu tun 1" })).toHaveAttribute("aria-selected", "true");
    expect(columnMenu("Zu tun")).toHaveFocus();
    fireEvent.click(screen.getByRole("tab", { name: "Idee 0" }));
    await waitFor(() => expect(columnMenu("Idee")).toBeInTheDocument());
  });
});

describe("order of the columns", () => {
  const access = { grants: [granted("youth", "tasks.read", "tasks.create", "tasks.labels")] };
  const standard = ["Idee", "Offen", "In Arbeit", "Wartet auf", "Erledigt"];
  const shuffled = ["done", "open", "idea", "in_progress", "waiting"].map((status) => columnsWith().find((c) => c.status === status)!);
  const surface = () => column("Offen").closest("section")!.parentElement!;
  /** A gap has no heading. */
  const shown = () => [...surface().children].map((c) => c.querySelector("h2")?.firstChild?.textContent ?? "gap");
  const head = (name: string) => screen.getByRole("heading", { name: new RegExp(`^${name} \\d+$`) }).closest<HTMLElement>("[draggable]");
  const overAt = (target: Element, x: number) => {
    const over = createEvent.dragOver(target, { dataTransfer });
    Object.defineProperty(over, "clientX", { value: x });
    fireEvent(target, over);
    return over.defaultPrevented;
  };
  const dragColumn = async (name: string, x: number) => {
    await card("Halle buchen");
    const source = head(name)!;
    fireEvent.dragStart(source, { dataTransfer });
    overAt(column("Erledigt"), x);
    return () => {
      fireEvent.drop(column("Erledigt"), { dataTransfer });
      fireEvent.dragEnd(source, { dataTransfer });
    };
  };

  it.each([
    ["In Arbeit", 10, ["In Arbeit", "Idee", "Offen", "Wartet auf", "Erledigt"]],
    ["Idee", 620, ["Offen", "In Arbeit", "Idee", "Wartet auf", "Erledigt"]],
    ["Offen", 1500, ["Idee", "In Arbeit", "Wartet auf", "Erledigt", "Offen"]],
  ])("puts „%s“ where its header was dropped (%i px)", async (name, x, order) => {
    layOut();
    open("", { access });
    const drop = await dragColumn(name, x);
    drop();
    expect(shown()).toEqual(order);
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(new URL(requests("PUT")[0]!.url).pathname).toBe("/api/tenants/t1/task-columns");
    const keys = { Idee: "idea", Offen: "open", "In Arbeit": "in_progress", "Wartet auf": "waiting", Erledigt: "done" } as Record<string, string>;
    expect(await sent("PUT")).toEqual({ columns: order.map((n) => ({ status: keys[n], version: 0 })) });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(`Die Spalte „${name}“ ist jetzt an Stelle ${order.indexOf(name) + 1} von 5.`));
    expect(shown()).toEqual(order);
  });

  it("shows a gap where the column will land", async () => {
    layOut();
    open("", { access });
    const drop = await dragColumn("Idee", 620);
    expect(shown()).toEqual(["Idee", "Offen", "In Arbeit", "gap", "Wartet auf", "Erledigt"]);
    expect(column("Offen").querySelector("li[aria-hidden=true]")).toBeNull();
    drop();
    expect(shown()).not.toContain("gap");
  });

  it.each([200, 340, 500])("sends nothing when a column is dropped at its own place (%i px)", async (x) => {
    layOut();
    open("", { access });
    const drop = await dragColumn("Offen", x);
    expect(shown()).toEqual(standard);
    drop();
    expect(shown()).toEqual(standard);
    expect(requests("PUT")).toHaveLength(0);
  });

  it("never mixes up columns and cards", async () => {
    layOut();
    open("", { access });
    const source = await card("Halle buchen");
    fireEvent.dragStart(source, { dataTransfer });
    expect(overAt(surface(), 600)).toBe(false);
    expect(shown()).toEqual(standard);
    fireEvent.drop(surface(), { dataTransfer });
    fireEvent.dragEnd(source, { dataTransfer });
    expect(requests("PUT")).toHaveLength(0);

    // The header belongs to its column.
    fireEvent.dragStart(source, { dataTransfer });
    expect(overAt(head("In Arbeit")!, 600)).toBe(true);
    expect(shown()).toEqual(standard);
    fireEvent.drop(head("In Arbeit")!, { dataTransfer });
    fireEvent.dragEnd(source, { dataTransfer });
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Halle buchen"]));
    expect(requests("PUT").map((r) => new URL(r.url).pathname)).toEqual(["/api/tenants/t1/tasks/Halle%20buchen/status"]);
  });

  it("moves by menu, says the new place and keeps the focus", async () => {
    open("", { access });
    await card("Halle buchen");
    chooseForColumn("Offen", "Nach links");
    expect(shown()).toEqual(["Offen", "Idee", "In Arbeit", "Wartet auf", "Erledigt"]);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Die Spalte „Offen“ ist jetzt an Stelle 1 von 5."));
    await waitFor(() => expect(columnMenu("Offen")).toHaveFocus());

    chooseForColumn("Offen", "Nach rechts");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Die Spalte „Offen“ ist jetzt an Stelle 2 von 5."));
    expect(shown()).toEqual(standard);
    expect((await sent("PUT")).columns.map((c: TaskColumn) => c.version)).toEqual([1, 1, 1, 1, 1]);
  });

  it("does not offer to go beyond the ends", async () => {
    open("", { access });
    await card("Halle buchen");
    for (const [name, blocked] of [["Idee", "Nach links"], ["Erledigt", "Nach rechts"]] as const) {
      fireEvent.click(columnMenu(name));
      expect(screen.getAllByRole("menuitem").filter((i) => i.getAttribute("aria-disabled") === "true").map((i) => i.textContent)).toEqual([blocked]);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    }
  });

  it("goes back and says why when somebody else was faster", async () => {
    const { server } = open("", { access, failing: { "PUT /task-columns": { status: 409, code: "outdated" } } });
    await card("Halle buchen");
    server.columns = shuffled;
    chooseForColumn("Offen", "Nach links");
    expect(shown()[0]).toBe("Offen");
    expect(await screen.findByRole("alert")).toHaveTextContent("Die Spalte „Offen“ wurde nicht verschoben. Jemand anderes hat die Spalten inzwischen geändert.");
    await waitFor(() => expect(shown()).toEqual(["Erledigt", "Offen", "Idee", "In Arbeit", "Wartet auf"]));
  });

  it("goes back when saving fails", async () => {
    open("", { access, failing: { "PUT /task-columns": { status: 500, code: "internal" } } });
    await card("Halle buchen");
    chooseForColumn("Offen", "Nach rechts");
    expect(await screen.findByRole("alert")).toHaveTextContent("Die Spalte „Offen“ wurde nicht verschoben. Das ging nicht.");
    expect(shown()).toEqual(standard);
  });

  it("offers neither menu nor dragging without the right", async () => {
    open();
    await card("Halle buchen");
    expect(screen.queryByRole("button", { name: /^Spalte/ })).not.toBeInTheDocument();
    expect(head("Offen")?.draggable ?? false).toBe(false);
  });

  it("does not drag the column while its name is being typed", async () => {
    open("", { access });
    await card("Halle buchen");
    expect(head("Offen")).toHaveAttribute("draggable", "true");
    fireEvent.click(screen.getByRole("button", { name: "Offen" }));
    const input = screen.getByRole("textbox");
    expect(input.closest("[draggable=true]")).toBeNull();
    // Selected text can be dragged by itself.
    layOut();
    fireEvent.dragStart(input, { dataTransfer });
    expect(overAt(column("Erledigt"), 1500)).toBe(false);
    expect(shown()).toHaveLength(5);
    fireEvent.drop(column("Erledigt"), { dataTransfer });
    expect(requests("PUT")).toHaveLength(0);
  });

  it("is the same in the menu of a card, the filter of the list and the status of a task", async () => {
    const { router } = open("", { columns: shuffled });
    await card("Halle buchen");
    expect(shown()).toEqual(["Erledigt", "Offen", "Idee", "In Arbeit", "Wartet auf"]);
    fireEvent.click(menuButton("Halle buchen"));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent).filter((t) => t.startsWith("Verschieben"))).toEqual(["Erledigt", "Idee", "In Arbeit", "Wartet auf"].map((n) => `Verschieben nach ${n}`));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Status" }));
    const inOrder = ["Erledigt", "Offen", "Idee", "In Arbeit", "Wartet auf", "Verworfen"];
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Nicht abgeschlossen", ...inOrder, "Alle, auch abgeschlossene"]);
    fireEvent.click(screen.getByRole("option", { name: "Offen" }));
    await act(() => router.navigate({ to: "/vereine/$tenantId/aufgaben/$taskId", params: { tenantId: "t1", taskId: "Halle buchen" } }));
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Status" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(inOrder);
  });

  it("is the same on the tabs, where the menu belongs to the shown column", async () => {
    beNarrow();
    open("", { access, columns: shuffled });
    await card("Halle buchen");
    const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent.slice(1));
    expect(tabs()).toEqual(["Erledigt", "Offen", "Idee", "In Arbeit", "Wartet auf"]);
    chooseForColumn("Offen", "Nach rechts");
    expect(tabs()).toEqual(["Erledigt", "Idee", "Offen", "In Arbeit", "Wartet auf"]);
    expect(screen.getByRole("tab", { name: "Offen 1" })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(columnMenu("Offen")).toHaveFocus());
  });
});

describe("filters", () => {
  const byOffice = task("Über mein Amt", { office: { id: 7, name: "Jugendwart" }, officeInCharge: true });
  const others = task("Fremd", { responsible: { ...zoe, hasAccess: true } });

  const finished = { ...byOffice, id: "f", title: "Fertig", status: "done" as const, responsible: undefined };
  const finishedByOthers = { ...finished, id: "g", title: "Fremdes Amt", office: { id: 8, name: "Kasse" } };
  const stepOnly = { ...others, id: "s", title: "Nur ein Schritt" };

  it("names the office on a card only while it is in charge", async () => {
    open("", { tasks: [byOffice, { ...byOffice, id: "p", title: "Übernommen", officeInCharge: false }] });
    expect(await card("Über mein Amt")).toHaveTextContent("Jugendwart");
    expect(await card("Übernommen")).not.toHaveTextContent("Jugendwart");
  });

  it("shows only own tasks, also those with an own step or of an own office", async () => {
    const { router } = open("", { tasks: [byOffice, others, stepOnly, finished, finishedByOthers], own: [byOffice, stepOnly, finished] });
    await card("Fremd");
    fireEvent.click(screen.getByRole("button", { name: "Nur meine" }));
    await waitFor(() => expect(screen.queryByText("Fremd")).not.toBeInTheDocument());
    expect(router.state.location.search).toEqual({ person: 1 });
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["Über mein Amt", "Nur ein Schritt"]));
    expect(titlesIn("Erledigt")).toEqual(["Fertig"]);
    expect(requests("GET").filter((r) => r.url.includes("/api/my-tasks")).map((r) => new URL(r.url).search)).toEqual([`?closedSince=${dayFromToday(-30)}`]);
    expect(screen.getByRole("button", { name: "Nur meine" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Nur meine" }));
    await card("Fremd");
    expect(router.state.location.search).toEqual({});
  });

  it("shows the same own tasks in the list", async () => {
    open("?ansicht=liste&person=1", { tasks: [byOffice, others, stepOnly, finished, finishedByOthers], own: [byOffice, stepOnly, finished] });
    expect(await screen.findByRole("link", { name: /Nur ein Schritt/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Über mein Amt/ })).toBeInTheDocument();
    expect(screen.queryByText("Fremd")).not.toBeInTheDocument();
    filter("Status", "Erledigt");
    expect(await screen.findByRole("link", { name: /Fertig/ })).toBeInTheDocument();
    expect(screen.queryByText("Fremdes Amt")).not.toBeInTheDocument();
    expect(requests("GET").filter((r) => r.url.includes("/api/my-tasks")).map((r) => new URL(r.url).search)).toEqual(["", "?closedSince=1970-01-01"]);
  });

  it("keeps an own card in sight after moving it, although finishing ends the own step", async () => {
    const { server } = open("?person=1", { tasks: [stepOnly], own: [stepOnly] });
    await chooseIn("Nur ein Schritt", "Verschieben nach Erledigt");
    server.own = [];
    await waitFor(() => expect(titlesIn("Erledigt")).toEqual(["Nur ein Schritt"]));
    await waitFor(() => expect(requests("GET").filter((r) => r.url.includes("/api/my-tasks"))).toHaveLength(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(titlesIn("Erledigt")).toEqual(["Nur ein Schritt"]);
  });

  it("ignores an area that is not among those of the reader", async () => {
    open("?bereich=999");
    await card("Halle buchen");
    expect(screen.getByRole("combobox", { name: "Bereich" })).toHaveTextContent("Alle Bereiche");
  });

  it("finds tasks nobody takes care of and can be cleared", async () => {
    const { router } = open("", { tasks: [others, task("Offen geblieben", { responsible: undefined })] });
    await card("Fremd");
    filter("Zuständig", "Niemand zuständig");
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["Offen geblieben"]));
    fireEvent.click(screen.getByRole("button", { name: "Filter zurücksetzen" }));
    await card("Fremd");
    expect(router.state.location.search).toEqual({});
  });

  it("ignores the status of the list on the board and keeps the rest when switching", async () => {
    const { router } = open("?ansicht=liste&status=done&bereich=1", { tasks: [others, task("Fertig", { status: "done" })] });
    expect(await screen.findByRole("link", { name: /Fertig/ })).toBeInTheDocument();
    expect(screen.queryByText("Fremd")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByText(/wer kümmert sich/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    await card("Fremd");
    expect(screen.queryByRole("combobox", { name: "Status" })).not.toBeInTheDocument();
    expect(screen.queryByText(/wer kümmert sich/)).not.toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ bereich: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ ansicht: "liste", bereich: 1 }));
  });
});

describe("narrow windows", () => {
  it("shows one column at a time and keeps it in the address", async () => {
    beNarrow();
    const { router } = open("", { tasks: [task("Halle buchen"), task("Sommerfest", { status: "idea" })] });
    await card("Halle buchen");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["1Idee", "1Offen", "0In Arbeit", "0Wartet auf", "0Erledigt"]);
    expect(screen.getByRole("tablist", { name: "Spalten" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Offen 1" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Sommerfest")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Idee 1" }));
    await card("Sommerfest");
    expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument();
    expect(router.state.location.search).toEqual({ spalte: "idea" });
  });

  it("opens the column of the address and leaves the focus on the tabs after a move", async () => {
    beNarrow();
    open("?spalte=idea", { tasks: [task("Sommerfest", { status: "idea" })] });
    await chooseIn("Sommerfest", "Verschieben nach Offen");
    await waitFor(() => expect(screen.queryByRole("link", { name: "Sommerfest" })).not.toBeInTheDocument());
    const message = shownMessage();
    expect(message).toBeVisible();
    expect(message).toHaveTextContent("„Sommerfest“ ist jetzt in „Offen“.");
    expect(screen.getByRole("tab", { name: "Offen 1" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Idee 0" })).toHaveFocus();
  });

  it("folds the filters and counts the active ones", async () => {
    beNarrow();
    open(`?person=1&frist=none&bereich=1`);
    await card("Halle buchen");
    expect(screen.getByRole("button", { name: "Nur meine" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Frist" })).not.toBeInTheDocument();
    const fold = screen.getByRole("button", { name: "Filter, 2 aktiv" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(fold);
    expect(await screen.findByRole("combobox", { name: "Frist" })).toBeInTheDocument();
  });
});

describe("quick add", () => {
  const start = async (into: string) => {
    fireEvent.click(await screen.findByRole("button", { name: `Aufgabe hinzufügen in „${into}“` }));
    return screen.getByRole("textbox", { name: /Was ist zu tun/ });
  };
  const add = (field: HTMLElement, title: string) => {
    fireEvent.change(field, { target: { value: title } });
    fireEvent.keyDown(field, { key: "Enter" });
  };

  it("creates an own task from a title in the filtered area and is ready for the next", async () => {
    const { router } = open("?bereich=2", { tasks: [], areas: [jugend, senioren] });
    const field = await start("Offen");
    add(field, "Turnier");
    await waitFor(() => expect(field).toHaveValue(""));
    expect(await sent("POST")).toEqual({ title: "Turnier", description: "", areaId: 2, responsibleId: 1, priority: "normal", status: "open" });
    expect(field).toHaveFocus();
    expect(router.state.location.pathname).toBe("/vereine/t1/aufgaben");
  });

  it("closes with Escape and gives the focus back", async () => {
    open();
    fireEvent.keyDown(await start("Offen"), { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: /Was ist zu tun/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aufgabe hinzufügen in „Offen“" })).toHaveFocus();
  });

  it("shows the new card and leaves an idea without anyone in charge", async () => {
    open("", { tasks: [] });
    add(await start("Idee"), "Sommerfest");
    await waitFor(() => expect(titlesIn("Idee")).toEqual(["Sommerfest"]));
    expect(await sent("POST")).toEqual({ title: "Sommerfest", description: "", areaId: 1, priority: "normal", status: "idea" });
    expect(screen.getByText("„Sommerfest“ ist angelegt.")).toBeInTheDocument();
  });

  it("says when the filters hide the new task", async () => {
    open("?frist=today", { tasks: [] });
    add(await start("Offen"), "Turnier");
    expect(await screen.findByText(/„Turnier“ ist angelegt.*Filter/)).toBeInTheDocument();
  });

  it("shows the new card among the own ones at once", async () => {
    open("?person=1", { tasks: [], own: [] });
    add(await start("Offen"), "Turnier");
    expect(await screen.findByText("„Turnier“ ist angelegt.")).toBeInTheDocument();
    await waitFor(() => expect(titlesIn("Offen")).toEqual(["Turnier"]));
  });

  it("asks for the area if there are several", async () => {
    open("", { tasks: [], areas: [jugend, senioren, { ...jugend, id: 3, name: "Ruht", active: false }] });
    const field = await start("In Arbeit");
    add(field, "Turnier");
    expect(await screen.findByText("Bitte wähle einen Bereich.")).toBeInTheDocument();
    expect(requests("POST")).toHaveLength(0);
    const area = within(field.closest("form")!).getByRole("combobox", { name: /Bereich/ });
    fireEvent.mouseDown(area);
    expect(screen.queryByRole("option", { name: /Ruht/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Senioren" }));
    fireEvent.submit(field.closest("form")!);
    await waitFor(async () => expect(await sent("POST")).toMatchObject({ areaId: 2, status: "in_progress", responsibleId: 1 }));
  });

  it("keeps the title when saving fails", async () => {
    open("", { failing: { "POST /tasks": { status: 500, code: "internal" } } });
    const field = await start("Offen");
    add(field, "Turnier");
    expect(await screen.findByRole("alert")).toHaveTextContent("„Turnier“ wurde nicht angelegt. Das ging nicht.");
    expect(field).toHaveValue("Turnier");
    expect(field).toHaveFocus();

    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not hide a failure behind the success in another column", async () => {
    const { server } = open("", { tasks: [], failing: { "POST /tasks": { status: 500, code: "internal" } } });
    const idea = await start("Idee");
    add(idea, "Sommerfest");
    await screen.findByRole("alert");
    server.failing = {};
    fireEvent.click(screen.getByRole("button", { name: "Aufgabe hinzufügen in „Offen“" }));
    add(within(column("Offen").parentElement!).getByRole("textbox", { name: /Was ist zu tun/ }), "Turnier");
    expect(await screen.findByText("„Turnier“ ist angelegt.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("„Sommerfest“ wurde nicht angelegt.");
    expect(idea).toHaveValue("Sommerfest");
  });

  it("keeps the title and says that it was not created when the reader changed to the list", async () => {
    open("", { failing: { "POST /tasks": { status: 500, code: "internal" } } });
    const field = await start("Offen");
    const finish = holdChanges("POST");
    add(field, "Turnier");
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    await waitFor(() => expect(field).not.toBeInTheDocument());
    await act(async () => finish("/tasks"));
    expect(await screen.findByRole("alert")).toHaveTextContent("„Turnier“ wurde nicht angelegt. Das ging nicht.");
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(await screen.findByRole("textbox", { name: /Was ist zu tun/ })).toHaveValue("Turnier");
  });

  describe("behind the tabs of a narrow window", () => {
    const tab = (name: RegExp) => {
      act(() => screen.getByRole("tab", { name }).focus());
      fireEvent.click(screen.getByRole("tab", { name }));
    };
    const typed = () => screen.findByRole("textbox", { name: /Was ist zu tun/ });
    const away = () => waitFor(() => expect(screen.queryByRole("textbox", { name: /Was ist zu tun/ })).not.toBeInTheDocument());

    it("keeps what was typed and does not pull the focus back to it", async () => {
      beNarrow();
      open("", { areas: [jugend, senioren] });
      const field = await start("Offen");
      fireEvent.change(field, { target: { value: "Turnier" } });
      fireEvent.mouseDown(within(field.closest("form")!).getByRole("combobox", { name: /Bereich/ }));
      fireEvent.click(screen.getByRole("option", { name: "Senioren" }));
      tab(/^Idee/);
      await away();
      tab(/^Offen/);
      expect(await typed()).toHaveValue("Turnier");
      expect(screen.getByRole("combobox", { name: /Bereich/ })).toHaveTextContent("Senioren");
      expect(screen.getByRole("tab", { name: /^Offen/ })).toHaveFocus();
    });

    it("says which task was not created, wherever the reader is by then", async () => {
      beNarrow();
      open("", { failing: { "POST /tasks": { status: 500, code: "internal" } } });
      const field = await start("Offen");
      const finish = holdChanges("POST");
      add(field, "Turnier");
      tab(/^Idee/);
      await away();
      await act(async () => finish("/tasks"));
      expect(await screen.findByRole("alert")).toHaveTextContent("„Turnier“ wurde nicht angelegt. Das ging nicht.");
      tab(/^Offen/);
      expect(await typed()).toHaveValue("Turnier");
    });

    it("does not send a title twice that is on its way", async () => {
      beNarrow();
      open("");
      const field = await start("Offen");
      const finish = holdChanges("POST");
      add(field, "Turnier");
      tab(/^Idee/);
      await away();
      tab(/^Offen/);
      fireEvent.keyDown(await typed(), { key: "Enter" });
      await act(async () => finish("/tasks"));
      await card("Turnier");
      expect(await typed()).toHaveValue("");
      expect(requests("POST")).toHaveLength(1);
    });
  });

  it("is only offered where work starts, and only to who may create tasks", async () => {
    open();
    await card("Halle buchen");
    expect(screen.getAllByRole("button", { name: /^Aufgabe hinzufügen/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Idee", "Offen", "In Arbeit"].map((c) => `Aufgabe hinzufügen in „${c}“`));
  });

  it("is missing without the right to create tasks", async () => {
    open("", { access: { grants: [granted("youth", "tasks.read")] } });
    await card("Halle buchen");
    expect(screen.queryByRole("button", { name: /Aufgabe/ })).not.toBeInTheDocument();
  });
});

it("explains what is missing to people without an area", async () => {
  open("", { tasks: [], areas: [] });
  expect(await screen.findByText("Noch kein Bereich für dich")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: /^Offen/ })).not.toBeInTheDocument();
});

it("shows the board to who manages all tasks, even without an area", async () => {
  open("", { areas: [], access: { grants: [granted("youth", "tasks.manage")] } });
  await card("Halle buchen");
  expect(screen.queryByText("Noch kein Bereich für dich")).not.toBeInTheDocument();
});

it("hides loaded cards as soon as access is refused", async () => {
  const { server, queryClient } = open();
  await card("Halle buchen");
  server.failing["GET /tasks"] = { status: 404, code: "not_found" };
  await reload(queryClient);
  await waitFor(() => expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument());
});
