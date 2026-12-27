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
const club = { id: "t1", name: "TTV Musterhausen", kind: "club", role: "admin" };
const health = { status: 200, body: { status: "ok", database: "ok" } };

// Node's Request rejects relative URLs; the browser resolves them against the page origin.
beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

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
      "/api/overview": { status: 200, body: [{ tenant: club, areas: [{ id: 1, name: "Jugend", active: true }] }] },
      "/api/health": health,
    });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Hallo Ada Admin" })).toBeInTheDocument();
    expect(screen.getAllByText("Konten").length).toBeGreaterThan(0);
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
