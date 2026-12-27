import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { ManagedTenant, Me } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";

const tenant: ManagedTenant = { id: "t1", version: 4, name: "TTV", kind: "club", active: true, members: 3, createdAt: "2026-12-27T10:00:00Z" };
const me: Me = { user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: true, mustChangePassword: false }, tenants: [] };

function renderPage() {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const path = new URL(input.url).pathname;
      if (input.method !== "GET") {
        sent.push({ method: input.method, path, body: await input.json() });
      }
      const body = path.endsWith("/auth/me")
        ? me
        : path.endsWith("/password-reset")
          ? { user: { id: 2, displayName: "Berta" }, username: "berta", temporaryPassword: "geheim-123" }
          : input.method === "POST"
            ? { tenant, admin: { user: { displayName: "Leo", username: "leo@example.org" }, temporaryPassword: "geheim-456" } }
            : input.method === "PUT"
              ? tenant
              : [tenant];
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient();
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/betrieb/vereine"] }))} />
    </Providers>,
  );
  return sent;
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("TenantsPage", () => {
  it("creates a tenant and shows the password of its admin", async () => {
    const sent = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Verein anlegen" }));
    fireEvent.change(screen.getByLabelText(/Name des Vereins/), { target: { value: "Bezirk Nord" } });
    fireEvent.change(screen.getByLabelText(/Name der Person/), { target: { value: "Leo" } });
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: "leo@example.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(await screen.findByText("geheim-456")).toBeInTheDocument();
    expect(sent).toEqual([
      { method: "POST", path: "/api/platform/tenants", body: { name: "Bezirk Nord", kind: "club", adminUsername: "leo@example.org", adminDisplayName: "Leo" } },
    ]);
  });

  it("explains what locking a tenant means", async () => {
    const sent = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "TTV bearbeiten" }));
    fireEvent.click(screen.getByLabelText("Zugang offen"));
    expect(screen.getByText(/Niemand kann/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(sent).toEqual([{ method: "PUT", path: "/api/platform/tenants/t1", body: { version: 4, name: "TTV", kind: "club", active: false } }]));
  });

  it("resets the password of any account by its login name", async () => {
    const sent = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Passwort zurücksetzen" }));
    fireEvent.change(screen.getByLabelText(/Anmeldename/), { target: { value: "berta" } });
    fireEvent.click(screen.getByRole("button", { name: "Zurücksetzen" }));
    expect(await screen.findByText("geheim-123")).toBeInTheDocument();
    expect(sent).toEqual([{ method: "POST", path: "/api/platform/password-reset", body: { username: "berta" } }]);
  });
});
