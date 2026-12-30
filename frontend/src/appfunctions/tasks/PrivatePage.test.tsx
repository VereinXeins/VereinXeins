import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, Task, TaskColumn, TaskColumnInput, TaskColumnOrderInput, TaskDetail, TaskInput, TaskLabel, Tenant } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const ada = { id: 1, displayName: "Ada" };
const task = (title: string, change: Partial<Task> = {}): Task => ({
  id: title, version: 3, title, area: { id: 9, name: "Intern", active: true }, responsible: { ...ada, hasAccess: true }, priority: "normal", status: "open",
  stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, labels: [], ...change,
});
const detailOf = (t: Task): TaskDetail => ({
  task: t, description: "", createdBy: ada, createdAt: "2026-12-01T10:00:00Z", comments: [],
  steps: [{ id: "s1", title: "Liste schreiben", done: false, canCheck: true }],
});

type Options = { space?: boolean; tasks?: Task[]; path?: string; failing?: Record<string, { status: number; code: string }> };

function open({ space = true, tasks = [], path = "/privat", failing = {} }: Options = {}) {
  const server = { space, tasks, labels: [] as TaskLabel[], columns: (["idea", "open", "in_progress", "waiting", "done"] as const).map((status): TaskColumn => ({ status, version: 0 })), failing };
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth")], appFunctions: [] };
  const me = (): Me => ({ user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant, { ...tenant, id: "t2", name: "Bezirk" }], privateTenantId: server.space ? "p1" : undefined });

  const answer = async (request: Request, url: string): Promise<unknown> => {
    if (request.method === "POST" && url === "/api/private-space") {
      server.space = true;
      return { tenantId: "p1" };
    }
    if (request.method === "POST" && url === "/api/tenants/p1/task-labels") {
      const { name } = (await request.clone().json()) as { name: string };
      server.labels = [{ id: name, name, version: 1, tasks: 0 }];
      return server.labels[0];
    }
    if (request.method === "POST") {
      const { title, status } = (await request.clone().json()) as TaskInput;
      const created = task(title, { version: 1, status });
      server.tasks = [...server.tasks, created];
      return detailOf(created);
    }
    if (request.method === "PUT" && url === "/api/tenants/p1/task-columns") {
      server.columns = ((await request.clone().json()) as TaskColumnOrderInput).columns.map(({ status, version }) => ({ status, version: version + 1 }));
      return server.columns;
    }
    if (request.method === "PUT" && url === "/api/tenants/p1/task-columns/open") {
      const { name, version } = (await request.clone().json()) as TaskColumnInput;
      server.columns = server.columns.map((c) => (c.status === "open" ? { ...c, name, version: version + 1 } : c));
      return server.columns.find((c) => c.status === "open");
    }
    if (url === "/api/tenants/p1/task-columns") return server.columns;
    if (url === "/api/auth/me") return me();
    if (url === "/api/tenants/p1/tasks") return server.tasks;
    if (url === "/api/tenants/p1/task-labels") return server.labels;
    const found = server.tasks.find((t) => url === `/api/tenants/p1/tasks/${t.id}`);
    return found ? detailOf(found) : [];
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = new URL(request.url).pathname;
      const failure = server.failing[`${request.method} ${url}`];
      const body = failure ? { code: failure.code, message: "Das ging nicht." } : await answer(request, url);
      return new Response(JSON.stringify(body), { status: failure?.status ?? 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, server };
}

const calls = () => vi.mocked(fetch).mock.calls.map(([input]) => input as Request);
const posted = () => calls().filter((r) => r.method === "POST").map((r) => new URL(r.url).pathname);
const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name} \\d+$`) });
const quickAdd = async (title: string) => {
  fireEvent.click(await screen.findByRole("button", { name: "Aufgabe hinzufügen in „Offen“" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Was ist zu tun?" }), { target: { value: title } });
  fireEvent.click(screen.getByRole("button", { name: "Hinzufügen" }));
};
const absent = (...labels: string[]) => {
  for (const label of labels) {
    expect(screen.queryByRole("combobox", { name: label })).not.toBeInTheDocument();
  }
};

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

it("shows empty columns without a space and asks for nothing of it", async () => {
  open({ space: false });
  expect(await screen.findByRole("heading", { level: 1, name: "Privat" })).toBeInTheDocument();
  expect(within(column("Offen")).queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(calls().filter((r) => r.url.includes("/tenants/"))).toEqual([]);
  expect(posted()).toEqual([]);
});

it("says who can get at private tasks", async () => {
  open();
  expect(await screen.findByText("Andere sehen diese Aufgaben nicht. Wer dein Passwort zurücksetzen darf oder den Server verwaltet, könnte aber technisch darauf zugreifen.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Wer ist das?" }));
  expect(screen.getByText(/Admins deines Vereins und Betreiber der App/)).toBeInTheDocument();
});

it("creates the space with the first task, once, and keeps the title if the task fails", async () => {
  const { server } = open({ space: false, failing: { "POST /api/tenants/p1/tasks": { status: 500, code: "internal" } } });
  await quickAdd("Schläger kleben");
  expect(await screen.findByText("Das ging nicht.")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Was ist zu tun?" })).toHaveValue("Schläger kleben");
  expect(posted()).toEqual(["/api/private-space", "/api/tenants/p1/tasks"]);

  server.failing = {};
  fireEvent.click(screen.getByRole("button", { name: "Hinzufügen" }));
  expect(await screen.findByRole("link", { name: "Schläger kleben" })).toHaveAttribute("href", "/privat/Schl%C3%A4ger%20kleben");
  expect(posted()).toEqual(["/api/private-space", "/api/tenants/p1/tasks", "/api/tenants/p1/tasks"]);
  const body = await calls().filter((r) => r.method === "POST").at(-1)!.clone().json();
  expect(body).not.toHaveProperty("areaId");
  expect(body).not.toHaveProperty("responsibleId");
});

it("creates the space with the first label", async () => {
  open({ space: false });
  fireEvent.click(await screen.findByRole("button", { name: "Labels verwalten" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Noch keine Labels.")).toBeInTheDocument();
  expect(within(dialog).getByText("Nur du siehst sie.")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Neues Label" }), { target: { value: "Haus" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));
  expect(await within(dialog).findByText("Haus")).toBeInTheDocument();
  expect(posted()).toEqual(["/api/private-space", "/api/tenants/p1/task-labels"]);
});

const changed = () => calls().filter((r) => r.method !== "GET").map((r) => new URL(r.url).pathname);

it("creates the space with the first name of a column", async () => {
  open({ space: false });
  fireEvent.click(await screen.findByRole("button", { name: "Offen" }));
  const field = screen.getByRole("textbox", { name: /^Name der Spalte/ });
  fireEvent.change(field, { target: { value: "Diese Woche" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(await screen.findByRole("button", { name: "Diese Woche" })).toBeInTheDocument();
  expect(changed()).toEqual(["/api/private-space", "/api/tenants/p1/task-columns/open"]);
});

it("creates the space when the columns are arranged first", async () => {
  open({ space: false });
  fireEvent.click(await screen.findByRole("button", { name: "Spalte „Offen“ ändern" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Nach links" }));
  const names = () => screen.getAllByRole("region").map((r) => r.getAttribute("data-scroll-restoration-id"));
  expect(names().slice(0, 2)).toEqual(["board-open", "board-idea"]);
  expect(await screen.findByText("Die Spalte „Offen“ ist jetzt an Stelle 1 von 5.")).toBeInTheDocument();
  expect(changed()).toEqual(["/api/private-space", "/api/tenants/p1/task-columns"]);
  expect(names().slice(0, 2)).toEqual(["board-open", "board-idea"]);
});

it("leaves out what only makes sense among several people", async () => {
  open({ tasks: [task("Netze")], path: "/privat?person=1&bereich=4" });
  const card = (await screen.findByRole("link", { name: "Netze" })).closest("li")!;
  expect(card.textContent).toBe("Netze");
  absent("Bereich", "Zuständig");
  expect(screen.queryByRole("button", { name: "Nur meine" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Aufgabe" }));
  await screen.findByRole("dialog");
  absent("Bereich", "Zuständig", "Vertretung");
  fireEvent.change(screen.getByRole("textbox", { name: "Was ist zu tun?" }), { target: { value: "Bälle" } });
  fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
  await waitFor(() => expect(posted()).toEqual(["/api/tenants/p1/tasks"]));
  expect(calls().some((r) => /areas|offices|assignees/.test(r.url))).toBe(false);
});

it("has a task page without people and areas", async () => {
  open({ tasks: [task("Netze")], path: "/privat/Netze" });
  expect(await screen.findByRole("heading", { level: 1, name: "Netze" })).toBeInTheDocument();
  expect(screen.queryByText("Zuständig")).not.toBeInTheDocument();
  expect(screen.queryByText("Vertretung")).not.toBeInTheDocument();
  expect(screen.queryByText("Intern")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Teilschritte ändern" }));
  expect(screen.getByLabelText("Fällig am")).toBeInTheDocument();
  absent("Zuständig");
  fireEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
  await screen.findByRole("dialog");
  absent("Bereich", "Zuständig", "Vertretung");
  expect(calls().some((r) => /areas|offices|assignees/.test(r.url))).toBe(false);
});

it("says so if the task does not exist", async () => {
  open({ path: "/privat/weg", failing: { "GET /api/tenants/p1/tasks/weg": { status: 404, code: "not_found" } } });
  expect(await screen.findByText("Das ging nicht.")).toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});

it("leads from a task link to the page while there is no space", async () => {
  const { router } = open({ space: false, path: "/privat/weg" });
  await screen.findByRole("heading", { level: 1, name: "Privat" });
  expect(router.state.location.pathname).toBe("/privat");
});

it("has its own menu entry without club tasks and is no club", async () => {
  open();
  const nav = (await screen.findAllByRole("navigation", { name: "Hauptnavigation" }))[0]!;
  expect(within(nav).getByRole("link", { name: "Privat" })).toHaveAttribute("aria-current", "page");
  const switcher = within(nav).getByRole("button", { name: /TTV/ });
  fireEvent.click(switcher);
  expect(await screen.findByRole("menuitem", { name: /Bezirk/ })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: /Privat/ })).not.toBeInTheDocument();
});
