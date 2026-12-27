import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { client } from "../api/gen/client.gen";
import { Providers } from "./Providers";
import { createAppRouter } from "./router";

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
const club = { id: "t1", name: "TTV Musterhausen", kind: "club", role: "admin", departments: [], modules: [] };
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
    expect(screen.queryByRole("link", { name: "Konten" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verwaltung" }));
    expect(screen.getByRole("link", { name: "Konten" })).toBeInTheDocument();
    expect(await screen.findByText("Jugend")).toBeInTheDocument();
    expect(screen.getAllByText("TTV Musterhausen").length).toBeGreaterThan(0);
  });

  it("hides admin pages from contributors", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: { user: { id: 2, username: "berta", displayName: "Berta", operator: false, mustChangePassword: false }, tenants: [{ ...club, role: "contributor" }] },
      },
      "/api/health": health,
    });
    renderAt("/vereine/t1/konten");
    expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
    expect(screen.queryByText("Konten")).not.toBeInTheDocument();
  });

  it("opens the category of the page and only one at a time", async () => {
    mockApi({
      "/api/auth/me": {
        status: 200,
        body: {
          user: { id: 1, username: "admin", displayName: "Ada Admin", operator: true, mustChangePassword: false },
          tenants: [{ ...club, modules: ["surveys"], departments: ["events"] }],
        },
      },
      "/api/tenants/t1/users": { status: 200, body: [] },
      "/api/tenants/t1/areas": { status: 200, body: [] },
      "/api/tenants/t1/surveys": { status: 200, body: [] },
    });
    renderAt("/vereine/t1/konten");
    expect(await screen.findByRole("link", { name: "Protokoll" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verwaltung" })).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: "Umfragen" }));
    expect(screen.getByRole("button", { name: "Verwaltung" })).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.queryByRole("link", { name: "Protokoll" })).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("link", { name: "Alle Umfragen" }));
    expect(await screen.findByRole("heading", { name: "Umfragen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Umfragen" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Umfragen" }));
    expect(screen.getByRole("button", { name: "Umfragen" })).toHaveAttribute("aria-expanded", "false");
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
    const district = { id: "t2", name: "Bezirk Nord", kind: "district", role: "contributor", departments: [], modules: [] };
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
      expect(await screen.findByRole("link", { name: /Kasse.*TTV Musterhausen/ })).toHaveAttribute("href", "/vereine/t1/bereiche");
      expect(screen.getByRole("link", { name: /Spielleitung.*Vertretung.*Bezirk Nord/ })).toBeInTheDocument();
    });

    it("keeps the operator area from everyone else", async () => {
      mockApi(routes);
      renderAt("/betrieb/vereine");
      expect(await screen.findByRole("heading", { name: "Hallo Berta" })).toBeInTheDocument();
      expect(screen.queryByText("Betrieb")).not.toBeInTheDocument();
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
