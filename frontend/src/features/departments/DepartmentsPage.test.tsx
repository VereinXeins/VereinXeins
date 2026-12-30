import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { DepartmentInfo, Me, Role } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";
import { catalog } from "./testdata";

function open(role: Role = "admin") {
  const me: Me = {
    user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role, admin: role === "admin", departments: ["board"], grants: [granted("board")], modules: [] }],
  };
  const departments: DepartmentInfo[] = [
    { key: "board", version: 1, name: "Vorstand", standard: true, active: true },
    { key: "d1", version: 1, name: "Festausschuss", standard: false, active: true },
    { key: "d2", version: 3, name: "Chronik", standard: false, active: false },
  ];
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      let status = 200;
      let body: unknown = pathname.endsWith("/auth/me") ? me : pathname.endsWith("/departments") ? departments : pathname.endsWith("/permissions") ? catalog : [];
      if (input.method !== "GET") {
        const change = (await input.json()) as { name: string; active?: boolean; version?: number };
        sent.push({ method: input.method, path: pathname, body: change });
        const taken = departments.some((d) => d.name.toLowerCase() === change.name.toLowerCase() && !pathname.endsWith(`/${d.key}`));
        const existing = departments.find((d) => pathname.endsWith(`/departments/${d.key}`));
        if (taken) {
          status = 409;
          body = { code: "conflict", message: "Ein Ressort mit diesem Namen gibt es schon." };
        } else if (existing) {
          Object.assign(existing, { name: change.name, active: change.active, version: existing.version + 1 });
          body = existing;
        } else {
          status = 201;
          body = { key: "d3", version: 1, name: change.name, standard: false, active: true };
          departments.push(body as DepartmentInfo);
        }
      }
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/ressorts"] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, sent };
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("DepartmentsPage", () => {
  it("leaves standard departments alone and marks inactive ones in words", async () => {
    open();
    const board = within(await screen.findByRole("listitem", { name: "Vorstand" }));
    expect(board.getByText("Standard")).toBeInTheDocument();
    expect(board.queryByRole("button")).not.toBeInTheDocument();

    const own = within(screen.getByRole("listitem", { name: "Festausschuss" }));
    expect(own.getByRole("button", { name: "Festausschuss umbenennen" })).toBeInTheDocument();
    expect(own.getByRole("button", { name: "Festausschuss deaktivieren" })).toBeInTheDocument();

    const inactive = within(screen.getByRole("listitem", { name: "Chronik" }));
    expect(inactive.getByText("inaktiv")).toBeInTheDocument();
    expect(inactive.getByRole("button", { name: "Chronik aktivieren" })).toBeInTheDocument();
  });

  it("adds a department and shows a taken name at the field", async () => {
    const { sent } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Ressort anlegen" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/Name/), { target: { value: "vorstand" } });
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    expect(await dialog.findByText("Ein Ressort mit diesem Namen gibt es schon.")).toBeInTheDocument();
    expect(dialog.getByLabelText(/Name/)).toBeInvalid();

    fireEvent.change(dialog.getByLabelText(/Name/), { target: { value: "Kassenprüfung" } });
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByRole("listitem", { name: "Kassenprüfung" })).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: "POST", path: "/api/tenants/t1/departments", body: { name: "Kassenprüfung", permissions: ["members.read"] } });
  });

  const choose = async (label: string, option: string) => {
    fireEvent.mouseDown(within(screen.getByRole("dialog")).getByRole("combobox", { name: label }));
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("starts a new department with the suggestion the admin picks and adjusts", async () => {
    const { sent } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Ressort anlegen" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/Name/), { target: { value: "Kassenprüfung" } });
    expect(await dialog.findByRole("checkbox", { name: /Mitglieder lesen/ })).toBeChecked();

    await choose("Rechte zum Start", "Leitung");
    expect(dialog.getByRole("checkbox", { name: /Protokoll lesen/ })).toBeChecked();
    await choose("Rechte zum Start", "Wie ein Standardressort");
    await choose("Standardressort", "Vorstand");
    expect(dialog.getByRole("checkbox", { name: /Mitglieder verwalten/ })).toBeChecked();
    await choose("Rechte zum Start", "Ohne Rechte");
    expect(dialog.getByRole("checkbox", { name: /Mitglieder lesen/ })).not.toBeChecked();

    fireEvent.click(dialog.getByRole("checkbox", { name: /Protokoll lesen/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ name: "Kassenprüfung", permissions: ["audit.read"] }));
  });

  it("renames without touching permissions and leads to the permissions of each department", async () => {
    const { sent, router } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Festausschuss umbenennen" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText(/Name/), { target: { value: "Feste" } });
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ version: 1, name: "Feste", active: true }));

    fireEvent.click(await screen.findByRole("link", { name: "Rechte von Vorstand" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/vereine/t1/ressorts/board"));
  });

  it("switches an own department off with its current version", async () => {
    const { sent } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Festausschuss deaktivieren" }));
    expect(await screen.findByRole("button", { name: "Festausschuss aktivieren" })).toBeInTheDocument();
    expect(sent).toEqual([{ method: "PUT", path: "/api/tenants/t1/departments/d1", body: { version: 1, name: "Festausschuss", active: false } }]);
  });

  it("is closed to contributors", async () => {
    const { router } = open("contributor");
    await waitFor(() => expect(router.state.location.pathname).not.toContain("ressorts"));
    expect(screen.queryByRole("button", { name: "Ressort anlegen" })).not.toBeInTheDocument();
  });
});
