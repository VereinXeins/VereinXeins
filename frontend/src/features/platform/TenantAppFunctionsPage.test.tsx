import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { ManagedTenant, Me } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";

const ttv: ManagedTenant = { id: "t1", version: 1, name: "TTV", kind: "club", active: true, members: 3, createdAt: "2026-12-27T10:00:00Z" };
const north: ManagedTenant = { ...ttv, id: "t2", name: "Bezirk Nord", kind: "district", active: false };
const me: Me = { user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: true, mustChangePassword: false }, tenants: [] };

function renderAt(path: string, tenants: ManagedTenant[]) {
  const enabled: Record<string, boolean> = { t1: true, t2: false };
  const sent: { path: string; body: unknown }[] = [];
  const surveys = (id: string) => ({ key: "surveys", name: "Umfragen", description: "Mitglieder befragen.", enabled: enabled[id] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      const id = pathname.split("/")[4] ?? "";
      let body: unknown = pathname.endsWith("/auth/me") ? me : pathname.endsWith("/app-functions") ? [surveys(id)] : tenants;
      if (input.method === "PUT") {
        const change = (await input.json()) as { enabled: boolean };
        sent.push({ path: pathname, body: change });
        enabled[id] = change.enabled;
        body = surveys(id);
      }
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient();
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }))} />
    </Providers>,
  );
  return sent;
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("TenantAppFunctionsPage", () => {
  it("switches a app function for the chosen club only", async () => {
    const sent = renderAt("/betrieb/app-funktionen", [north, ttv]);
    expect(await screen.findByText("Wähle zuerst einen Verein aus.")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: /Verein/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Bezirk Nord (gesperrt)" }));
    fireEvent.click(await screen.findByRole("switch", { name: "Umfragen für Bezirk Nord" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Umfragen für Bezirk Nord" })).toBeChecked());
    expect(sent).toEqual([{ path: "/api/platform/tenants/t2/app-functions/surveys", body: { enabled: true } }]);
  });

  it("opens the club that was picked in the list of clubs", async () => {
    renderAt("/betrieb/vereine", [north, ttv]);
    fireEvent.click(await screen.findByRole("link", { name: "App-Funktionen von TTV" }));
    expect(await screen.findByRole("switch", { name: "Umfragen für TTV" })).toBeChecked();
  });

  it("does not fall back to another club if the link names an unknown one", async () => {
    renderAt("/betrieb/app-funktionen?verein=fremd", [ttv]);
    expect(await screen.findByText(/Diesen Verein gibt es nicht/)).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("needs no choice if there is only one club", async () => {
    renderAt("/betrieb/app-funktionen", [ttv]);
    expect(await screen.findByRole("switch", { name: "Umfragen für TTV" })).toBeInTheDocument();
  });
});
