import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Me, Office, UpdateOfficeRequest } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const me: Me = {
  user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
  tenants: [{ id: "t1", name: "TTV", kind: "club", admin: true, departments: ["board"], grants: [granted("board")], appFunctions: [] }],
};

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("OfficeDialog", () => {
  const ada = { id: 1, displayName: "Ada" };
  const ben = { id: 2, displayName: "Ben" };
  const openOffice = async (office: Partial<Office>, tenant: Partial<Me["tenants"][number]>, { active = true, refused = false } = {}) => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: Request) => {
        const path = new URL(input.url).pathname;
        const bodies: Record<string, unknown> = {
          "/api/auth/me": { ...me, tenants: [{ ...me.tenants[0]!, ...tenant }] },
          "/api/tenants/t1/areas": [{ id: 1, version: 1, name: "Jugend", active }],
          "/api/tenants/t1/areas/1/offices": [{ id: 5, version: 1, areaId: 1, name: "Jugendleitung", ...office }],
          "/api/tenants/t1/office-holders": [ada, ben],
          "/api/tenants/t1/task-assignees": [ada],
        };
        const denied = refused && path.endsWith("/task-assignees");
        const body = denied ? { code: "forbidden", message: "Kein Zugriff." } : (bodies[path] ?? []);
        return Promise.resolve(new Response(JSON.stringify(body), { status: denied ? 403 : 200, headers: { "Content-Type": "application/json" } }));
      }),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <Providers queryClient={queryClient}>
        <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/bereiche"] }))} />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Jugendleitung bearbeiten" }));
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Inhaber" }));
    return screen.findByRole("option", { name: "Ben" });
  };
  const withTasks = { grants: [granted("board", "areas.manage", "tasks.manage")], appFunctions: ["tasks" as const] };

  it("says before saving that the tasks of the office will not reach somebody", async () => {
    fireEvent.click(await openOffice({ holder: ada }, withTasks));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ohne Zugang zu den Aufgaben des Bereichs: Ben.");
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Inhaber" }));
    fireEvent.click(await screen.findByRole("option", { name: "Ada" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["the server refuses to say", withTasks, { refused: true }],
    ["the person may not see any tasks", { ...withTasks, grants: [granted("board", "areas.manage")] }, {}],
  ])("says that it cannot check the access when %s", async (_, tenant, server) => {
    const ben = await openOffice({}, tenant, server);
    expect(screen.queryByText(/lässt sich hier nicht prüfen/)).not.toBeInTheDocument();
    fireEvent.click(ben);
    expect(await screen.findByText(/lässt sich hier nicht prüfen/)).toBeInTheDocument();
  });

  it("says nothing about access in a deactivated area, whose tasks rest", async () => {
    fireEvent.click(await openOffice({}, withTasks, { active: false }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([input]) => (input as Request).url.includes("task-assignees"))).toBe(false);
  });

  it("asks nothing about tasks where the club has none", async () => {
    fireEvent.click(await openOffice({}, { ...withTasks, appFunctions: [] }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([input]) => (input as Request).url.includes("task-assignees"))).toBe(false);
  });

  it("keeps the input and asks before replacing a change of someone else", async () => {
    let saved: Office = { id: 5, version: 1, areaId: 1, name: "Kasse" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        const respond = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
        if (input.method === "PUT") {
          const body = (await input.json()) as UpdateOfficeRequest;
          if (body.version !== saved.version) {
            return respond({ code: "outdated", message: "Inzwischen geändert." }, 409);
          }
          saved = { ...saved, version: saved.version + 1, name: body.name };
          return respond(saved);
        }
        if (path.endsWith("/auth/me")) return respond(me);
        if (path.endsWith("/offices")) return respond([saved]);
        if (path.endsWith("/areas")) return respond([{ id: 1, version: 1, name: "Jugend", active: true }]);
        return respond([]);
      }),
    );
    const queryClient = new QueryClient();
    render(
      <Providers queryClient={queryClient}>
        <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/bereiche"] }))} />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Kasse bearbeiten" }));
    saved = { ...saved, version: 2, name: "Finanzen" };

    fireEvent.change(screen.getByLabelText(/Bezeichnung/), { target: { value: "Kassenwart" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    const overwrite = await screen.findByRole("button", { name: "Trotzdem speichern" });
    expect(screen.getByText(/Finanzen/, { selector: "[role=dialog] *" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Bezeichnung/)).toHaveValue("Kassenwart");
    expect(saved.name).toBe("Finanzen");

    fireEvent.click(overwrite);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(saved.name).toBe("Kassenwart");
  });
});
