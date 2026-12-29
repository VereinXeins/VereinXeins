import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, Tenant, TenantSetup } from "../api/gen";
import { client } from "../api/gen/client.gen";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";
import { granted } from "../test-grants";

const ada = { id: 1, displayName: "Ada" };
const jugend = { id: 1, version: 1, name: "Jugend", active: true };
const adaAccount = { ...ada, version: 1, username: "ada@example.org", role: "admin", active: true, departments: [], areaIds: [], operator: false, shared: false, mustChangePassword: false };
const openSetup: TenantSetup = { version: 1, skippedSteps: [], finished: false };

function open(path: string, access: Partial<Tenant> = {}, data: Record<string, unknown> = {}, saveStatus = 200) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", role: "admin", departments: ["board"], grants: [granted("board")], modules: [], setup: openSetup, ...access };
  const me: Me = { user: { ...ada, version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };
  const bodies: Record<string, unknown> = { "/api/auth/me": me, "/api/tenants/t1/users": [adaAccount], "/api/tenants/t1/audit": { entries: [] }, ...data };
  const saved: TenantSetup[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      let status = 200;
      let body = bodies[pathname] ?? [];
      if (pathname.endsWith("/setup") && input.method === "PUT") {
        const sent = (await input.json()) as TenantSetup;
        saved.push(sent);
        status = saveStatus;
        body = status === 200 ? { ...sent, version: sent.version + 1 } : { code: "outdated", message: "Inzwischen geändert." };
      }
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, saved };
}

const step = (name: string) => screen.findByRole("heading", { level: 2, name });

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe("club setup", () => {
  it("opens on the first visit of an empty club, but only once", async () => {
    const { router } = open("/vereine/t1/uebersicht");
    expect(await step("Verein und Bereiche")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Verwaltung" })).getByRole("link", { name: "Ersteinrichtung" })).toBeInTheDocument();

    await router.navigate({ to: "/vereine/t1/uebersicht" });
    expect(await screen.findByRole("link", { name: "Einrichtung starten" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/vereine/t1/uebersicht");
  });

  it("works without browser storage", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new DOMException("denied", "SecurityError"); },
      setItem: () => { throw new DOMException("denied", "SecurityError"); },
      clear: () => undefined,
    });
    const { router } = open("/vereine/t2/uebersicht", { id: "t2" });
    await step("Verein und Bereiche");
    await router.navigate({ to: "/vereine/t2/uebersicht" });
    expect(await screen.findByRole("link", { name: "Einrichtung starten" })).toBeInTheDocument();
  });

  it.each([
    ["areas", { "/api/tenants/t1/areas": [jugend] }],
    ["several accounts", { "/api/tenants/t1/users": [adaAccount, { ...adaAccount, id: 2 }] }],
  ])("is not forced on clubs with %s", async (_, data) => {
    const { router } = open("/vereine/t1/uebersicht", {}, data);
    expect(await screen.findByRole("link", { name: /^Einrichtung (starten|fortsetzen)$/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/vereine/t1/uebersicht");
  });

  it("is closed to contributors", async () => {
    const { router } = open("/vereine/t1/einrichtung", { role: "contributor", setup: undefined });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("opens the first open step and skips it", async () => {
    const { router, saved } = open("/vereine/t1/einrichtung", {}, { "/api/tenants/t1/areas": [jugend] });
    expect(await step("Personen und Ämter")).toHaveFocus();
    expect(await screen.findByRole("button", { name: "Zweiten Admin anlegen" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Vorerst überspringen" }));
    expect(await step("Mitglieder")).toHaveFocus();
    expect(saved).toEqual([{ version: 1, skippedSteps: ["people"], finished: false }]);

    router.history.back();
    await step("Personen und Ämter");
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await step("Mitglieder");
    expect(saved).toHaveLength(1);
  });

  it("offers usual areas as a filled-in dialog", async () => {
    open("/vereine/t1/einrichtung?schritt=verein", {}, { "/api/tenants/t1/areas": [jugend] });
    await step("Verein und Bereiche");
    expect(screen.queryByRole("button", { name: "Jugend" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vorstand" }));
    expect(within(await screen.findByRole("dialog")).getByLabelText(/Name/)).toHaveValue("Vorstand");
  });

  it("suggests the admin role for the second admin", async () => {
    open("/vereine/t1/einrichtung?schritt=personen");
    fireEvent.click(await screen.findByRole("button", { name: "Zweiten Admin anlegen" }));
    expect(within(await screen.findByRole("dialog")).getByLabelText("Rolle")).toHaveTextContent("Admin");
  });

  it("gives the second admin the own departments of who creates the account, not the standard ones", async () => {
    const departments = [
      { key: "board", version: 1, name: "Vorstand", standard: true, active: true },
      { key: "d-admin", version: 1, name: "Verwaltung", standard: false, active: true },
    ];
    open("/vereine/t1/einrichtung?schritt=personen", { departments: ["board", "d-admin"], grants: [granted("board"), granted("d-admin")] }, { "/api/tenants/t1/departments": departments });
    fireEvent.click(await screen.findByRole("button", { name: "Zweiten Admin anlegen" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Verwaltung")).toBeInTheDocument();
    expect(dialog.queryByText("Vorstand")).not.toBeInTheDocument();
  });

  it("shows the steps to an admin without permissions and asks for nothing they may not read", async () => {
    open("/vereine/t1/einrichtung", { departments: [], grants: [] });
    expect(await step("Verein und Bereiche")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const requested = vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url).pathname);
    expect(requested).not.toContain("/api/tenants/t1/members");
  });

  it("counts the channels a club uses", async () => {
    const channels = [{ channel: "email", version: 2, used: true, note: "" }, { channel: "signal", version: 1, used: false, note: "" }];
    open("/vereine/t1/einrichtung?schritt=kanaele", {}, { "/api/tenants/t1/channels": channels });
    await step("Kanäle");
    expect(screen.getByRole("status")).toHaveTextContent("Erledigt: 1 Kanal");
    expect(screen.getByRole("switch", { name: "E-Mail nutzen" })).toBeChecked();
  });

  it("finishes and disappears from the navigation", async () => {
    const { router, saved } = open("/vereine/t1/einrichtung?schritt=fertig", { modules: ["surveys"], departments: ["events"], grants: [granted("events")] });
    await step("Fertig");
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Umfrage anlegen" })).toHaveAttribute("href", "/vereine/t1/umfragen/neu");
    fireEvent.click(screen.getByRole("button", { name: "Einrichtung abschließen" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/vereine/t1/uebersicht"));
    expect(saved).toEqual([{ version: 1, skippedSteps: [], finished: true }]);
    expect(await screen.findByRole("link", { name: "Ersteinrichtung noch einmal öffnen" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ersteinrichtung" })).not.toBeInTheDocument();
  });

  it("stays on the step if saving fails", async () => {
    open("/vereine/t1/einrichtung?schritt=mitglieder", {}, {}, 409);
    await step("Mitglieder");
    fireEvent.click(screen.getByRole("button", { name: "Vorerst überspringen" }));
    expect(await screen.findByText("Inzwischen geändert.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Mitglieder" })).toBeInTheDocument();
  });
});
