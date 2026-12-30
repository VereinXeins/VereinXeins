import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";

import type { Area, Me, MyProcessStep, Task, Tenant } from "../api/gen";
import { client } from "../api/gen/client.gen";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";
import { granted } from "../test-grants";

const eva = { id: 1, displayName: "Eva", hasAccess: true };
const area = { id: 1, name: "Jugend", active: true };
const task = (title: string, change: Partial<Task> = {}): Task => ({
  id: title, version: 1, title, area, status: "open", priority: "normal", responsible: eva, stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, labels: [], ...change,
});
const step = (title: string, change: Partial<MyProcessStep> = {}): MyProcessStep => ({
  id: title, tenant: { id: "t1", name: "TTV" }, runId: "r1", runTitle: "Sommerausflug", title, claimed: false, department: "events", ...change,
});

type Data = { tasks?: Task[]; steps?: MyProcessStep[]; areas?: Partial<Area>[]; appFunctions?: Tenant["appFunctions"] };

function open(page: string, { tasks = [], steps = [], areas = [area], appFunctions = ["tasks", "processes"] }: Data) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["events"], grants: [granted("events", "tasks.read", "tasks.create")], appFunctions };
  const me: Me = { user: { id: eva.id, displayName: eva.displayName, version: 1, username: "eva@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };
  const bodies: Record<string, unknown> = { "/api/auth/me": me, "/api/my-process-steps": steps, "/api/tenants/t1/tasks": tasks, "/api/tenants/t1/areas": areas };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => Promise.resolve(new Response(JSON.stringify(bodies[new URL(input.url).pathname] ?? []), { status: 200, headers: { "Content-Type": "application/json" } }))),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: [`/vereine/t1/${page}`] }))} />
    </Providers>,
  );
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("own tasks of a club", () => {
  it("lists tasks and process steps by due date", async () => {
    open("aufgaben", {
      tasks: [task("Halle", { dueDate: "2027-03-01" }), task("Netze"), task("Fremd", { responsible: { id: 2, displayName: "Emil", hasAccess: true } })],
      steps: [step("Bus buchen", { dueDate: "2027-02-01", claimed: true }), step("Anderswo", { tenant: { id: "t2", name: "Bezirk" } })],
    });
    const list = within(await screen.findByRole("region", { name: "Aufgaben" }));
    expect(list.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/vereine/t1/prozesse/r1", "/vereine/t1/aufgaben/Halle", "/vereine/t1/aufgaben/Netze"]);
    expect(list.getByRole("link", { name: /Bus buchen.*Sommerausflug.*von dir übernommen/ })).toBeInTheDocument();
  });

  it("shows steps to people without an area", async () => {
    open("aufgaben", { areas: [], steps: [step("Bus buchen")] });
    expect(await screen.findByRole("link", { name: /Bus buchen/ })).toBeInTheDocument();
    expect(screen.queryByText("Noch kein Bereich für dich")).not.toBeInTheDocument();
  });

  it("says so when there is nothing to do", async () => {
    open("aufgaben", {});
    expect(await screen.findByText("Für dich ist gerade nichts zu tun")).toBeInTheDocument();
  });

  it("shows steps on the overview even without the tasks app function", async () => {
    open("uebersicht", { appFunctions: ["processes"], steps: [step("Bus buchen")] });
    expect(await screen.findByRole("link", { name: /Bus buchen/ })).toHaveAttribute("href", "/vereine/t1/prozesse/r1");
    expect(screen.getByRole("link", { name: "Prozesse öffnen" })).toHaveAttribute("href", "/vereine/t1/prozesse");
  });
});
