import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { DepartmentDetail, Me, Role } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";
import { catalog } from "./testdata";

function open(key = "board", role: Role = "admin") {
  const me: Me = {
    user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role, admin: role === "admin", departments: ["board"], grants: [granted("board")], modules: [] }],
  };
  const details: Record<string, DepartmentDetail> = {
    board: {
      department: { key: "board", version: 4, name: "Vorstand", standard: true, active: true },
      permissions: ["audit.read", "members.read"],
      people: [{ id: 1, displayName: "Ada" }],
    },
    d1: { department: { key: "d1", version: 1, name: "Festausschuss", standard: false, active: false }, permissions: ["members.read"], people: [] },
  };
  const sent: { path: string; body: unknown }[] = [];
  let outdated = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
      if (pathname.endsWith("/auth/me")) return json(me);
      if (pathname.endsWith("/permissions") && input.method === "GET") return json(catalog);
      const detail = details[pathname.split("/")[5] ?? ""];
      if (input.method === "PUT" && detail) {
        const body = (await input.json()) as { version: number; permissions: string[] };
        sent.push({ path: pathname, body });
        if (outdated) {
          outdated = false;
          detail.department.version += 1;
          detail.permissions = ["members.manage"];
          return json({ code: "outdated", message: "Inzwischen geändert." }, 409);
        }
        detail.department.version += 1;
        detail.permissions = [...body.permissions].sort();
        return json(detail);
      }
      return detail ? json(detail) : json([]);
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [`/vereine/t1/ressorts/${key}`] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  const changeElsewhere = async () => {
    details.board!.department.version += 1;
    details.board!.permissions = ["members.manage"];
    details.board!.department.name = "Vorstand, neu geladen";
    await queryClient.invalidateQueries();
  };
  return { router, sent, changeMeanwhile: () => (outdated = true), changeElsewhere };
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("DepartmentPage", () => {
  it("shows the permissions by subject, what differs from the standard and who is in the department", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Vorstand" })).toBeInTheDocument();
    const members = within(await screen.findByRole("group", { name: "Mitglieder" }));
    expect(members.getByRole("checkbox", { name: /Mitglieder lesen/ })).toBeChecked();
    expect(members.getByRole("checkbox", { name: /Mitglieder verwalten/ })).not.toBeChecked();
    expect(members.getByText("Erklärung zu Mitglieder lesen")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Protokoll" })).getByRole("checkbox", { name: /Protokoll lesen/ })).toBeChecked();

    expect(screen.getAllByText("weicht vom Standard ab")).toHaveLength(1);
    expect(screen.getByText("Weicht in einem Recht von unserem Standard ab.")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Personen" })).getByText("Ada")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speichern" })).toBeDisabled();
  });

  it("saves the ticked permissions with the version of the department", async () => {
    const { sent } = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Protokoll lesen/ }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(sent).toEqual([{ path: "/api/tenants/t1/departments/board/permissions", body: { version: 4, permissions: ["members.read"] } }]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Speichern" })).toBeDisabled());
    expect(screen.getByRole("checkbox", { name: /Protokoll lesen/ })).not.toBeChecked();
  });

  it("resets a standard department to our standard, saved only on confirmation", async () => {
    const { sent } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Auf Standard zurücksetzen" }));
    expect(screen.getByRole("checkbox", { name: /Mitglieder verwalten/ })).toBeChecked();
    expect(screen.getByText("Entspricht unserem Standard.")).toBeInTheDocument();
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ version: 4, permissions: ["members.read", "members.manage", "audit.read"] }));
  });

  it("shows what someone else saved meanwhile and overwrites it only on a second confirmation", async () => {
    const { sent, changeMeanwhile } = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Protokoll lesen/ }));
    changeMeanwhile();
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(await screen.findByText(/Rechte: Mitglieder verwalten/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Protokoll lesen/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Trotzdem speichern" }));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ version: 5, permissions: ["members.read"] }));
    await waitFor(() => expect(screen.queryByText(/Rechte: Mitglieder verwalten/)).not.toBeInTheDocument());
  });

  it("keeps the version the ticks are based on when the page reloads underneath them", async () => {
    const { sent, changeElsewhere } = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Protokoll lesen/ }));
    await changeElsewhere();
    expect(await screen.findByRole("heading", { name: "Vorstand, neu geladen" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ version: 4, permissions: ["members.read"] }));
  });

  it("drops the notice about someone else's change together with the own ticks", async () => {
    const { changeMeanwhile } = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Protokoll lesen/ }));
    changeMeanwhile();
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(await screen.findByText(/Rechte: Mitglieder verwalten/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(screen.queryByText(/Rechte: Mitglieder verwalten/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speichern" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Mitglieder verwalten/ })).toBeChecked();
  });

  it("has no standard for own departments and says when one gives nothing", async () => {
    open("d1");
    expect(await screen.findByRole("checkbox", { name: /Mitglieder lesen/ })).toBeChecked();
    expect(screen.queryByRole("button", { name: "Auf Standard zurücksetzen" })).not.toBeInTheDocument();
    expect(screen.queryByText("weicht vom Standard ab")).not.toBeInTheDocument();
    expect(screen.getByText(/Das Ressort ist inaktiv/)).toBeInTheDocument();
    expect(screen.getByText("Niemand ist in diesem Ressort.")).toBeInTheDocument();
  });

  it("is closed to contributors", async () => {
    const { router } = open("board", "contributor");
    await waitFor(() => expect(router.state.location.pathname).not.toContain("ressorts"));
  });
});
