import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { DepartmentInfo, Me, User } from "../../api/gen";
import { listOfficesQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const user: User = {
  id: 7,
  version: 1,
  username: "berta@example.org",
  displayName: "Berta",
  role: "contributor", admin: false,
  active: true,
  shared: false,
  mustChangePassword: false,
  departments: ["youth"],
  areaIds: [],
  createdAt: "2026-12-27T10:00:00Z",
};
const me: Me = {
  user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
  tenants: [{ id: "t1", name: "TTV", kind: "club", role: "admin", admin: true, departments: ["board"], grants: [granted("board")], modules: [] }],
};

const departments: DepartmentInfo[] = [
  { key: "board", version: 1, name: "Vorstand", standard: true, active: true },
  { key: "youth", version: 1, name: "Jugend", standard: true, active: true },
  { key: "d1", version: 1, name: "Festausschuss", standard: false, active: true },
  { key: "d2", version: 2, name: "Chronik", standard: false, active: false },
];

async function openDialog(listed: User) {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname;
      const body = path.endsWith("/auth/me") ? me : path.endsWith("/users") ? [listed] : path.endsWith("areas") ? [] : path.endsWith("/departments") ? departments : listed;
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/konten"] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Berta bearbeiten" }));
  return queryClient;
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("UserDialog", () => {
  it("lets areas be chosen for admins too", async () => {
    await openDialog({ ...user, role: "admin", admin: true });
    expect(screen.queryByText("alle")).not.toBeInTheDocument();
    expect(screen.queryByText(/Admins sehen alle Bereiche/)).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Bereiche" })).toBeEnabled();
    expect(screen.getByText("Aufgaben und Ämter dieser Bereiche sind sichtbar.")).toBeInTheDocument();
    const requested = vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url).pathname);
    expect(requested).toContain("/api/tenants/t1/assignable-areas");
    expect(requested).not.toContain("/api/tenants/t1/areas");
  });

  it("warns about lost offices and refreshes them after deactivating", async () => {
    const queryClient = await openDialog(user);
    const officesKey = listOfficesQueryKey({ path: { tenantId: "t1", areaId: 1 } });
    queryClient.setQueryData(officesKey, []);

    expect(screen.queryByText(/ihre Ämter/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Zugang aktiv"));
    expect(screen.getByText(/ihre Ämter/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(queryClient.getQueryState(officesKey)?.isInvalidated).toBe(true);
  });

  it("makes an account an admin with a switch and sends no role", async () => {
    await openDialog(user);
    const admin = screen.getByLabelText("Admin");
    expect(admin).not.toBeChecked();
    expect(screen.queryByLabelText("Rolle")).not.toBeInTheDocument();
    fireEvent.click(admin);
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const put = vi.mocked(fetch).mock.calls.map(([input]) => input as Request).find((r) => r.method === "PUT");
    const body = (await put?.clone().json()) as Record<string, unknown>;
    expect(body).toMatchObject({ admin: true });
    expect(body).not.toHaveProperty("role");
  });

  it("shows departments and sends changed ones", async () => {
    await openDialog(user);
    expect(screen.getAllByText("Jugend")).toHaveLength(2);

    const field = screen.getByRole("combobox", { name: "Ressorts" });
    fireEvent.mouseDown(field);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Vorstand", "Jugend", "Festausschuss"]);
    fireEvent.click(screen.getByRole("option", { name: "Vorstand" }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const requests = vi.mocked(fetch).mock.calls.map(([input]) => input as Request);
    const put = requests.find((r) => r.method === "PUT");
    expect(await put?.clone().json()).toMatchObject({ departments: ["youth", "board"] });
  });

  it("keeps an assigned inactive department and says that it does not count", async () => {
    await openDialog({ ...user, departments: ["youth", "d2"] });
    expect(await screen.findByText("Chronik (inaktiv)")).toBeInTheDocument();
    expect(screen.getByText(/Inaktive Ressorts zählen zurzeit nicht/)).toBeInTheDocument();
  });

  it("does not let tenant admins rename accounts used elsewhere", async () => {
    await openDialog({ ...user, shared: true });
    expect(screen.getByLabelText(/^Name/)).toBeDisabled();
    expect(screen.getByText(/außerhalb dieses Vereins/)).toBeInTheDocument();
  });
});
