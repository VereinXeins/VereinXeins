import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";

import type { Me, Survey, Task, Tenant } from "../api/gen";
import { meQueryKey } from "../features/auth/session";
import { client } from "../api/gen/client.gen";
import { dayFromToday } from "../appfunctions/surveys/deadline";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";
import { granted } from "../test-grants";

const ada = { id: 1, displayName: "Ada" };
const survey: Survey = {
  id: "s1", version: 1, name: "Sommerfest", description: "Wer kommt?", department: "sports", items: [], mandatory: false,
  anonymous: false, targetGroups: ["passive"], status: "running", deadline: dayFromToday(10), responsible: ada, viewers: [], participants: 4, responded: 1,
};
const member = { id: "m1", version: 1, firstName: "Mia", lastName: "Fantasie", targetGroups: ["passive"], active: true };

function open(access: Partial<Tenant>, data: Record<string, unknown> = {}, failing: string[] = []) {
  const departments = access.departments ?? ["sports"];
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: true, departments, grants: departments.map((d) => granted(d)), appFunctions: ["surveys"], ...access };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };
  const bodies: Record<string, unknown> = {
    "/api/auth/me": me,
    "/api/tenants/t1/areas": [{ id: 1, version: 1, name: "Jugend", active: true }],
    "/api/tenants/t1/areas/1/offices": [
      { id: 1, version: 1, areaId: 1, name: "Leitung", holder: ada },
      { id: 2, version: 1, areaId: 1, name: "Kasse" },
    ],
    "/api/tenants/t1/members": [member, { ...member, id: "m2", active: false }],
    "/api/tenants/t1/surveys": [survey],
    "/api/tenants/t1/audit": { entries: [] },
    ...data,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => Promise.resolve(new Response(JSON.stringify(bodies[new URL(input.url).pathname] ?? []), { status: failing.some((f) => input.url.includes(f)) ? 403 : 200, headers: { "Content-Type": "application/json" } }))),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/uebersicht"] }))} />
    </Providers>,
  );
  return { queryClient, me, tenant };
}

const requested = () => vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url).pathname);

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("DashboardPage", () => {
  it("counts active members and points out vacant offices and due reminders", async () => {
    open({}, { "/api/tenants/t1/surveys": [{ ...survey, dueReminder: 1 }] });
    expect(await screen.findByRole("link", { name: /1 Amt ist unbesetzt.*Kasse/ })).toHaveAttribute("href", "/vereine/t1/bereiche");
    expect(screen.getByRole("link", { name: /1\. Erinnerung fällig.*Sommerfest/ })).toHaveAttribute("href", "/vereine/t1/umfragen/s1");
    expect(screen.getByRole("link", { name: /^1\s*Mitglieder/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ersteinrichtung" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ersteinrichtung noch einmal öffnen" })).toBeInTheDocument();
  });

  const orphan = (id: string, change: Partial<Task> = {}): Task => ({
    id, version: 1, title: id, area: { id: 1, name: "Jugend", active: true }, status: "open", priority: "normal", stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, labels: [], ...change,
  });
  const withTasks: Partial<Tenant> = { appFunctions: ["tasks"], grants: [granted("sports", "tasks.read")] };

  it("counts unfinished tasks nobody is in charge of, ideas aside, and leads to them", async () => {
    open(withTasks, {
      "/api/tenants/t1/tasks": [orphan("a"), orphan("b", { status: "waiting" }), orphan("c", { status: "idea" }), orphan("d", { responsible: { ...ada, hasAccess: true } })],
    });
    expect(await screen.findByRole("link", { name: /2 Aufgaben ohne Zuständige/ })).toHaveAttribute("href", "/vereine/t1/aufgaben?person=niemand");
  });

  it("says nothing when every task has somebody", async () => {
    open(withTasks, { "/api/tenants/t1/tasks": [orphan("c", { status: "idea" })] });
    expect(await screen.findByText("Gerade ist nichts offen.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /ohne Zuständige/ })).not.toBeInTheDocument();
  });

  it("guides admins through an empty club", async () => {
    open({ departments: [], appFunctions: [], setup: { version: 2, skippedSteps: ["people"], finished: false } }, { "/api/tenants/t1/areas": [], "/api/tenants/t1/members": [] });
    expect(await screen.findByText("1 von 6 Schritten")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Einrichtung fortsetzen" })).toHaveAttribute("href", "/vereine/t1/einrichtung");
    expect(screen.queryByRole("button", { name: "Umfrage anlegen" })).not.toBeInTheDocument();
  });

  it("only requests and shows what contributors may see", async () => {
    open({ admin: false, departments: [], appFunctions: [] });
    expect(await screen.findByText("Gerade ist nichts offen.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /anlegen/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Ersteinrichtung/)).not.toBeInTheDocument();
    for (const path of ["members", "surveys", "audit"]) {
      expect(requested()).not.toContain(`/api/tenants/t1/${path}`);
    }
  });

  it("points out vacant offices to who manages areas, and recent changes to who reads the audit log", async () => {
    open({ admin: false, grants: [granted("sports", "areas.manage")] });
    expect(await screen.findByRole("link", { name: /1 Amt ist unbesetzt/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bereich anlegen" })).toBeInTheDocument();
    expect(screen.queryByText("Zuletzt geändert")).not.toBeInTheDocument();
    expect(requested()).not.toContain("/api/tenants/t1/audit");
  });

  it("shows recent changes with the permission for the audit log only", async () => {
    open({ admin: false, grants: [granted("sports", "audit.read")] });
    expect(await screen.findByText("Zuletzt geändert")).toBeInTheDocument();
    await waitFor(() => expect(requested()).toContain("/api/tenants/t1/audit"));
    expect(screen.queryByRole("link", { name: /unbesetzt/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bereich anlegen" })).not.toBeInTheDocument();
  });

  it("leaves admins without departments the setup and nothing that needs a permission", async () => {
    open({ grants: [] });
    expect(await screen.findByRole("link", { name: "Ersteinrichtung noch einmal öffnen" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /anlegen/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /unbesetzt/ })).not.toBeInTheDocument();
    expect(requested()).not.toContain("/api/tenants/t1/audit");
    expect(requested()).not.toContain("/api/tenants/t1/members");
  });

  it("hides member figures already loaded once the access is gone", async () => {
    const { queryClient, me, tenant } = open({ admin: false });
    expect(await screen.findByText("Mitglieder nach Zielgruppe")).toBeInTheDocument();
    act(() => queryClient.setQueryData<Me>(meQueryKey, { ...me, tenants: [{ ...tenant, departments: [], grants: [] }] }));
    await waitFor(() => expect(screen.queryByText("Mitglieder nach Zielgruppe")).not.toBeInTheDocument());
  });

  it("does not count vacant offices or keep loading when offices fail", async () => {
    open({}, {}, ["/areas/1/offices"]);
    expect(await screen.findByText(/Es konnte nicht alles geladen werden/)).toBeInTheDocument();
    expect(screen.queryByText(/unbesetzt/)).not.toBeInTheDocument();
  });
});
