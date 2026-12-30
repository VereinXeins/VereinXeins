import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";

import type { Me, Tenant } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

function open(access: Partial<Tenant>) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", role: "contributor", admin: false, departments: ["board"], grants: [], modules: [], ...access };
  const me: Me = { user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false }, tenants: [tenant] };
  const bodies: Record<string, unknown> = {
    "/api/auth/me": me,
    "/api/tenants/t1/areas": [{ id: 1, version: 1, name: "Jugend", active: true }],
    "/api/tenants/t1/areas/1/offices": [{ id: 5, version: 1, areaId: 1, name: "Kasse" }],
    "/api/tenants/t1/office-holders": [{ id: 2, displayName: "Zoe" }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => Promise.resolve(new Response(JSON.stringify(bodies[new URL(input.url).pathname] ?? []), { headers: { "Content-Type": "application/json" } }))),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/bereiche"] }))} />
    </Providers>,
  );
}

const requested = () => vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url).pathname);

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("AreasPage", () => {
  it("is read-only without the permission, also for admins", async () => {
    open({ role: "admin", admin: true });
    expect(await screen.findByText("Kasse")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /bearbeiten|anlegen/ })).not.toBeInTheDocument();
  });

  it("lets who manages areas fill offices without being an admin", async () => {
    open({ grants: [granted("board", "areas.manage")] });
    const edit = await screen.findByRole("button", { name: "Kasse bearbeiten" });
    expect(screen.getByRole("button", { name: "Bereich anlegen" })).toBeInTheDocument();
    fireEvent.click(edit);
    fireEvent.mouseDown(within(await screen.findByRole("dialog")).getByRole("combobox", { name: "Inhaber" }));
    expect(await screen.findByRole("option", { name: "Zoe" })).toBeInTheDocument();
    expect(requested()).not.toContain("/api/tenants/t1/users");
  });
});
