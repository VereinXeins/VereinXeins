import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Area, Me, Task, TaskDetail, Tenant, UpdateTaskStatusRequest } from "../../api/gen";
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

/** own are the tasks /api/my-tasks names. */
type Server = { tasks: Task[]; areas: Area[]; own: Task[]; failing: Record<string, { status: number; code: string }> };

function open(search = "", { access = {}, ...given }: Partial<Server> & { access?: Partial<Tenant> } = {}) {
  const server: Server = { tasks: [task("Halle buchen")], areas: [jugend], own: [], failing: {}, ...given };
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth", "tasks.read", "tasks.create")], appFunctions: ["tasks"], ...access };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };

  const answer = async (request: Request, path: string): Promise<unknown> => {
    if (request.method === "PUT") {
      const { status, waitingFor } = (await request.clone().json()) as UpdateTaskStatusRequest;
      const id = decodeURIComponent(path.split("/")[2]!);
      server.tasks = server.tasks.map((t) => (t.id === id ? { ...t, version: t.version + 1, status, waitingFor } : t));
      return detailOf(server.tasks.find((t) => t.id === id)!);
    }
    if (request.method === "POST") {
      const { title, status = "open" } = (await request.clone().json()) as Task;
      const created = task(title, { version: 1, status });
      server.tasks = [...server.tasks, created];
      return detailOf(created);
    }
    return { "/api/auth/me": me, "/api/my-tasks": server.own.map((t) => ({ id: t.id, task: t, ownSteps: [] })), "/areas": server.areas, "/tasks": server.tasks }[path] ?? [];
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
const menuButton = (title: string) => screen.getByRole("button", { name: `„${title}“ verschieben` });
const chooseIn = async (title: string, item: string) => {
  await card(title);
  menuButton(title).focus();
  fireEvent.click(menuButton(title));
  const entry = await screen.findByRole("menuitem", { name: item });
  entry.focus();
  fireEvent.keyDown(entry, { key: "Enter" });
};
const drag = async (title: string, to: string) => {
  const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: "" };
  const source = await card(title);
  fireEvent.dragStart(source, { dataTransfer });
  const over = createEvent.dragOver(column(to), { dataTransfer });
  fireEvent(column(to), over);
  if (over.defaultPrevented) {
    fireEvent.drop(column(to), { dataTransfer });
  }
  fireEvent.dragEnd(source, { dataTransfer });
};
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
        task("Voll", { dueDate: dayFromToday(1), priority: "important", labels, stepsDone: 2, stepsTotal: 5, status: "waiting", waitingFor: "Gemeinde", comments: 2, office: { id: 7, name: "Kasse" }, deputy: { ...zoe, hasAccess: false } }),
        task("Leer", { responsible: undefined }),
      ],
    });
    const full = await card("Voll");
    for (const text of ["Ada", "Zoe (Vertretung, kein Zugang)", "Kasse", "morgen fällig", "Wichtig", "Turnier", "+1", "2/5 Schritte", "2 Kommentare", "wartet auf Gemeinde"]) {
      expect(full).toHaveTextContent(text);
    }
    expect((await card("Leer")).textContent).toBe("LeerNiemand zuständig");
    expect(screen.getByRole("link", { name: "Voll" })).toHaveAttribute("href", "/vereine/t1/aufgaben/Voll");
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
    expect(await sent("PUT")).toEqual({ status: "in_progress", version: 3 });
    expect(requests("PUT")[0]!.url).toContain("/api/tenants/t1/tasks/Halle%20buchen/status");
  });

  it("sends nothing when a card is dropped where it was", async () => {
    open();
    await drag("Halle buchen", "Offen");
    expect(requests("PUT")).toHaveLength(0);
  });

  it("shows where a dragged card will land", async () => {
    open("", { tasks: [task("Halle buchen"), task("Netze", { status: "in_progress" })] });
    const dataTransfer = { setData: () => {}, setDragImage: () => {} };
    const source = await card("Halle buchen");
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(column("In Arbeit"), { dataTransfer });
    const [gap, netze] = column("In Arbeit").querySelectorAll("li");
    expect(gap).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: "„Halle buchen“ verschieben" })).not.toBeInTheDocument();
    expect(netze).toHaveTextContent("Netze");
    fireEvent.dragEnd(source, { dataTransfer });
    expect(column("In Arbeit").querySelectorAll("li")).toHaveLength(1);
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
    const message = screen.getByText("„Halle buchen“ ist jetzt in „In Arbeit“.");
    expect(message.closest(".MuiSnackbar-root")).toBeVisible();
    expect(screen.getByRole("status")).toContainElement(message);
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
      "Verschieben nach Idee", "Verschieben nach In Arbeit", "Verschieben nach Wartet auf", "Verschieben nach Erledigt", "Verwerfen",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Verwerfen" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Verwerfen" }));
    await waitFor(() => expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument());
    expect(await sent("PUT")).toEqual({ status: "discarded", version: 3 });
    expect(column("Offen")).toHaveFocus();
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
    expect(menuButton("Halle buchen")).toHaveAttribute("aria-disabled", "false");
  });

  it("does not move a card again while it is on its way, even if another one follows", async () => {
    const finish: Record<string, () => void> = {};
    open("", { tasks: [task("Halle buchen"), task("Netze")] });
    await card("Halle buchen");
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const { method, url } = input as Request;
      if (method === "PUT") {
        await new Promise<void>((resolve) => (finish[url.includes("Netze") ? "Netze" : "Halle buchen"] = resolve));
      }
      return answer(input, init);
    });
    await drag("Halle buchen", "In Arbeit");
    await drag("Netze", "In Arbeit");
    await waitFor(() => expect(requests("PUT")).toHaveLength(2));
    for (const title of ["Halle buchen", "Netze"]) {
      expect(menuButton(title)).toHaveAttribute("aria-disabled", "true");
      expect(await card(title)).not.toHaveAttribute("draggable", "true");
    }
    fireEvent.click(menuButton("Halle buchen"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    act(() => finish["Netze"]!());
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Netze"]));
    expect(menuButton("Netze")).toHaveAttribute("aria-disabled", "false");
    expect(menuButton("Halle buchen")).toHaveAttribute("aria-disabled", "true");
    act(() => finish["Halle buchen"]!());
    await waitFor(() => expect(titlesIn("In Arbeit")).toEqual(["Halle buchen", "Netze"]));
    expect(menuButton("Halle buchen")).toHaveAttribute("aria-disabled", "false");
  });

  const reload = (queryClient: QueryClient) => act(() => queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId: "t1" } }) }));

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
    const source = await card("Halle buchen");
    const dataTransfer = { setData: () => {}, setDragImage: () => {} };
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(column("In Arbeit"), { dataTransfer });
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

describe("filters", () => {
  const byOffice = task("Über mein Amt", { office: { id: 7, name: "Jugendwart" }, officeInCharge: true });
  const others = task("Fremd", { responsible: { ...zoe, hasAccess: true } });

  const finished = { ...byOffice, id: "f", title: "Fertig", status: "done" as const, responsible: undefined };
  const finishedByOthers = { ...finished, id: "g", title: "Fremdes Amt", office: { id: 8, name: "Kasse" } };
  const stepOnly = { ...others, id: "s", title: "Nur ein Schritt" };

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
    expect(screen.getByText("„Sommerfest“ ist jetzt in „Offen“.").closest(".MuiSnackbar-root")).toBeVisible();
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
    expect(await screen.findByText("Das ging nicht.")).toBeInTheDocument();
    expect(field).toHaveValue("Turnier");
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

it("hides loaded cards as soon as access is refused", async () => {
  const { server, queryClient } = open();
  await card("Halle buchen");
  server.failing["GET /tasks"] = { status: 404, code: "not_found" };
  await act(() => queryClient.invalidateQueries({ queryKey: listTasksQueryKey({ path: { tenantId: "t1" } }) }));
  await waitFor(() => expect(screen.queryByText("Halle buchen")).not.toBeInTheDocument());
});
