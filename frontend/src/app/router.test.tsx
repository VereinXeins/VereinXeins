import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { client } from "../api/gen/client.gen";
import { Providers } from "./Providers";
import { createAppRouter, isOwnPath } from "./router";
import { granted } from "../test-grants";

type Routes = Record<string, { status: number; body: unknown }>;

function mockApi(routes: Routes) {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      const path = new URL(url, "http://localhost").pathname;
      const route = routes[path] ?? { status: 404, body: { code: "not_found", message: "Nicht gefunden." } };
      return Promise.resolve(
        new Response(JSON.stringify(route.body), { status: route.status, headers: { "Content-Type": "application/json" } }),
      );
    }),
  );
}

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, queryClient };
}

const unauthenticated = { status: 401, body: { code: "unauthenticated", message: "Bitte melde dich an." } };
const club = { id: "t1", name: "TTV Musterhausen", kind: "club", admin: true, departments: ["board"], grants: [granted("board")], appFunctions: [] };
const health = { status: 200, body: { status: "ok", database: "ok" } };

// Node's Request rejects relative URLs; the browser resolves them against the page origin.
beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("routing", () => {
  it("sends visitors to the first-time setup while no account exists", async () => {
    mockApi({ "/api/auth/me": unauthenticated, "/api/setup": { status: 200, body: { required: true } } });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Ersteinrichtung" })).toBeInTheDocument();
  });

  it("asks for the setup code when the server requires one", async () => {
    mockApi({ "/api/auth/me": unauthenticated, "/api/setup": { status: 200, body: { required: true, codeRequired: true } } });
    renderAt("/");
    expect(await screen.findByLabelText(/Einrichtungscode/)).toBeInTheDocument();
  });

  it("drops cached data of the previous account on login", async () => {
    mockApi({
      "/api/auth/me": unauthenticated,
      "/api/auth/login": {
        status: 200,
        body: { user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false }, tenants: [] },
      },
      "/api/health": health,
    });
    const { queryClient } = renderAt("/anmelden");
    queryClient.setQueryData(["previous-account"], "private");
    fireEvent.change(await screen.findByLabelText(/E-Mail-Adresse/), { target: { value: "berta" } });
    fireEvent.change(screen.getByLabelText(/Passwort/), { target: { value: "bertas-passwort" } });
    fireEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
    await waitFor(() => expect(queryClient.getQueryData(["previous-account"])).toBeUndefined());
  });

  it("sends signed-out visitors to the login", async () => {
    mockApi({ "/api/auth/me": unauthenticated, "/api/setup": { status: 200, body: { required: false } } });
    renderAt("/vereine/t1/bereiche");
    expect(await screen.findByRole("heading", { name: "Anmelden" })).toBeInTheDocument();
  });

  it("leads to the linked page with its filters and open card after signing in", async () => {
    const me = { user: { id: 1, username: "ada", displayName: "Ada", operator: false, mustChangePassword: false }, tenants: [{ ...club, grants: [granted("board", "tasks.read")], appFunctions: ["tasks"] }] };
    mockApi({ "/api/auth/me": unauthenticated, "/api/auth/login": { status: 200, body: me }, "/api/setup": { status: 200, body: { required: false } } });
    const { router } = renderAt("/vereine/t1/aufgaben?ansicht=liste&karte=t1.a1");
    fireEvent.change(await screen.findByLabelText(/E-Mail-Adresse/), { target: { value: "ada" } });
    fireEvent.change(screen.getByLabelText(/Passwort/), { target: { value: "adas-passwort" } });
    fireEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    await waitFor(() => expect(router.state.location.href).toBe("/vereine/t1/aufgaben?ansicht=liste&karte=t1.a1"));
  });

  it("leads on from the login page to the linked page when somebody is signed in already", async () => {
    mockApi({ "/api/auth/me": { status: 200, body: { user: { id: 1, username: "ada", displayName: "Ada", operator: false, mustChangePassword: false }, tenants: [club] } } });
    const { router } = renderAt("/anmelden?redirect=%2Fprofil%3Fkarte%3Dt1.a1");
    await waitFor(() => expect(router.state.location.href).toBe("/profil?karte=t1.a1"));
  });

  it("shows the admin navigation to admins", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: {
          user: { id: 1, username: "admin", displayName: "Ada Admin", operator: true, mustChangePassword: false },
          tenants: [club],
        },
      },
      "/api/overview": { status: 200, body: [{ tenant: club, areas: [{ id: 1, name: "Jugend", active: true }], offices: [] }] },
      "/api/health": health,
    });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Hallo Ada Admin" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Verwaltung" })).getByRole("link", { name: "Konten" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Verein" })).getByRole("button", { name: "Mitglieder & Ämter" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "App-Funktionen" })).not.toBeInTheDocument();
    expect(screen.getAllByText("TTV Musterhausen").length).toBeGreaterThan(0);
  });

  it("hides admin pages from contributors", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false }, tenants: [{ ...club, admin: false, departments: [], grants: [] }] },
      },
      "/api/health": health,
    });
    renderAt("/vereine/t1/konten");
    expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
    expect(screen.queryByText("Konten")).not.toBeInTheDocument();
    expect(screen.queryByText("Verwaltung")).not.toBeInTheDocument();
  });

  it("offers contributors the pages their permissions open, but not those of admins", async () => {
    const tenant = { ...club, admin: false, departments: ["press"], grants: [granted("press", "audit.read")] };
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false }, tenants: [tenant] },
      },
      "/api/health": health,
      "/api/tenants/t1/audit": { status: 200, body: { entries: [] } },
    });
    renderAt("/vereine/t1/konten");
    expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
    expect(screen.getByText("Verwaltung")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Protokoll" })).toBeInTheDocument();
    for (const name of ["Konten", "Ressorts & Rechte", "Kanäle"]) {
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });

  it("keeps admins without departments away from what needs a permission", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 1, username: "admin", displayName: "Ada Admin", operator: false, mustChangePassword: false }, tenants: [{ ...club, departments: [], grants: [] }] },
      },
      "/api/health": health,
    });
    renderAt("/vereine/t1/protokoll");
    expect(await screen.findByRole("heading", { name: "Hallo Ada Admin" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Konten" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Protokoll" })).not.toBeInTheDocument();
  });

  it("opens the category of the page and only one at a time", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: {
          user: { id: 1, username: "admin", displayName: "Ada Admin", operator: true, mustChangePassword: false },
          tenants: [{ ...club, appFunctions: ["surveys"], departments: ["events"], grants: [granted("events")] }],
        },
      },
      "/api/tenants/t1/users": { status: 200, body: [] },
      "/api/tenants/t1/areas": { status: 200, body: [] },
      "/api/tenants/t1/surveys": { status: 200, body: [] },
    });
    const { router } = renderAt("/vereine/t1/bereiche");
    expect(await screen.findByRole("link", { name: "Bereiche & Ämter" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mitglieder & Ämter" })).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: "Umfragen" }));
    expect(screen.getByRole("button", { name: "Mitglieder & Ämter" })).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.queryByRole("link", { name: "Bereiche & Ämter" })).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("link", { name: "Alle Umfragen" }));
    expect(await screen.findByRole("heading", { name: "Umfragen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Umfragen" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Umfragen" }));
    expect(screen.getByRole("button", { name: "Umfragen" })).toHaveAttribute("aria-expanded", "false");

    router.history.back();
    await waitFor(() => expect(screen.getByRole("button", { name: "Mitglieder & Ämter" })).toHaveAttribute("aria-expanded", "true"));

    await router.navigate({ to: "/vereine/t1/umfragen/neu" });
    await waitFor(() => expect(screen.getAllByRole("link", { current: "page" }).map((l) => l.textContent)).toEqual(["Umfrage anlegen"]));
  });

  it("links to the tasks directly, without a category to open", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: {
          user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false },
          tenants: [{ ...club, admin: false, appFunctions: ["tasks"] }],
        },
      },
      "/api/tenants/t1/tasks": { status: 200, body: [] },
      "/api/tenants/t1/areas": { status: 200, body: [] },
      "/api/tenants/t1/task-labels": { status: 200, body: [] },
    });
    renderAt("/vereine/t1/aufgaben");
    const link = await screen.findByRole("link", { name: "Aufgaben" });
    expect(link).toHaveAttribute("href", "/vereine/t1/aufgaben");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: "Aufgaben" })).not.toBeInTheDocument();
    expect(screen.queryByText("Meine Aufgaben")).not.toBeInTheDocument();
    expect(screen.queryByText("Alle Aufgaben")).not.toBeInTheDocument();
  });

  it("gives operators an area of their own, separate from the club", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 1, username: "admin", displayName: "Ada Admin", operator: true, mustChangePassword: false }, tenants: [club] },
      },
      "/api/overview": { status: 200, body: [] },
      "/api/platform/tenants": { status: 200, body: [] },
      "/api/health": health,
    });
    const { router } = renderAt("/");
    fireEvent.click(await screen.findByRole("link", { name: "Admin-Bereich" }));
    expect(await screen.findByRole("navigation", { name: "Admin-Bereich" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/betrieb/vereine");
    expect(screen.queryByRole("navigation", { name: "Hauptnavigation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Konten" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Systemstatus" }));
    expect(await screen.findByText("Datenbank: erreichbar")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Zurück zu den Vereinen" }));
    expect(await screen.findByRole("navigation", { name: "Hauptnavigation" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("opens the list of clubs at the root of the admin area", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 1, username: "admin", displayName: "Ada Admin", operator: true, mustChangePassword: false }, tenants: [] },
      },
      "/api/platform/tenants": { status: 200, body: [] },
    });
    const { router } = renderAt("/betrieb");
    expect(await screen.findByRole("heading", { name: "Vereine" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/betrieb/vereine");
  });

  it("leaves tenants the account does not belong to", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false }, tenants: [club] },
      },
      "/api/overview": { status: 200, body: [] },
      "/api/health": health,
    });
    renderAt("/vereine/fremd/bereiche");
    expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
  });

  describe("with several tenants", () => {
    const district = { id: "t2", name: "Bezirk Nord", kind: "district", admin: false, departments: [], grants: [], appFunctions: [] };
    const berta = { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false };
    const area = (id: number, name: string) => ({ status: 200, body: [{ id, name, active: true }] });
    const routes: Routes = {
      "/api/auth/me": { status: 200, body: { user: berta, tenants: [club, district] } },
      "/api/overview": {
        status: 200,
        body: [
          { tenant: club, areas: [], offices: [{ id: 1, name: "Kasse", areaName: "Jugend", deputy: false }] },
          { tenant: district, areas: [], offices: [{ id: 2, name: "Spielleitung", areaName: "Spielbetrieb", deputy: true }] },
        ],
      },
      "/api/tenants/t1/areas": area(1, "Jugend"),
      "/api/tenants/t2/areas": area(2, "Spielbetrieb"),
      "/api/tenants/t1/users": { status: 200, body: [] },
      "/api/tenants/t1/areas/1/offices": { status: 200, body: [] },
      "/api/tenants/t2/areas/2/offices": { status: 200, body: [] },
      "/api/health": health,
    };

    const switchTo = async (name: RegExp) => {
      fireEvent.click(await screen.findByRole("button", { name: /Verein wechseln/ }));
      fireEvent.click(await screen.findByRole("menuitem", { name }));
    };

    it("keeps the page when switching", async () => {
      mockApi(routes);
      const { router } = renderAt("/vereine/t1/bereiche");
      expect(await screen.findByRole("heading", { name: "Jugend" })).toBeInTheDocument();
      await switchTo(/Bezirk Nord/);
      expect(await screen.findByRole("heading", { name: "Spielbetrieb" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Jugend" })).not.toBeInTheDocument();
      expect(router.state.location.pathname).toBe("/vereine/t2/bereiche");
    });

    it("falls back to a page the role may see", async () => {
      mockApi(routes);
      const { router } = renderAt("/vereine/t1/konten");
      await switchTo(/Bezirk Nord/);
      await waitFor(() => expect(router.state.location.pathname).toBe("/vereine/t2/uebersicht"));
    });

    it("remembers the last tenant on pages without one", async () => {
      mockApi(routes);
      const { router } = renderAt("/vereine/t2/bereiche");
      await screen.findByRole("heading", { name: "Spielbetrieb" });
      await router.navigate({ to: "/" });
      await screen.findByRole("heading", { name: "Hallo Berta" });
      expect(screen.getByRole("button", { name: /Verein wechseln/ })).toHaveTextContent("Bezirk Nord");
    });

    it("lists the own offices of all tenants", async () => {
      mockApi(routes);
      renderAt("/");
      expect(await screen.findByRole("link", { name: /TTV Musterhausen.*Dein Amt: Kasse/ })).toHaveAttribute("href", "/vereine/t1/uebersicht");
      expect(screen.getByRole("link", { name: /Bezirk Nord.*Du vertrittst das Amt: Spielleitung/ })).toBeInTheDocument();
    });

    it("keeps the operator area from everyone else", async () => {
      mockApi(routes);
      renderAt("/betrieb/vereine");
      expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
      expect(screen.queryByText("Admin-Bereich")).not.toBeInTheDocument();
    });
  });

  it("forces a password change for temporary passwords", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: true }, tenants: [] },
      },
    });
    renderAt("/");
    expect(await screen.findByText(/vorläufiges Passwort bekommen/)).toBeInTheDocument();
  });
});

test("after the login only pages of the app are opened", () => {
  expect(isOwnPath("/aufgaben?filter=offen")).toBe(true);
  for (const foreign of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)", "", undefined]) {
    expect(isOwnPath(foreign)).toBe(false);
  }
});
