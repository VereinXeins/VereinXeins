import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Me, TaskLabel, Tenant } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const labels: TaskLabel[] = [
  { id: "l1", version: 2, name: "Turnier", tasks: 1 },
  { id: "l2", version: 3, name: "Turniere", tasks: 7 },
  { id: "l3", version: 1, name: "Alt", tasks: 0 },
];
const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["youth"], grants: [granted("youth", "tasks.read", "tasks.labels")], appFunctions: ["tasks"] };
const me: Me = { user: { id: 1, displayName: "Ada", version: 1, username: "ada@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };

async function open(failure?: { status: number; code: string }) {
  let stored = labels;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname;
      const failed = input.method !== "GET" && failure;
      const gone = input.method === "DELETE" || path.endsWith("/merge") ? path.split("/task-labels/")[1]?.split("/")[0] : undefined;
      if (!failed) {
        stored = stored.filter((l) => l.id !== gone);
      }
      const body = failed ? { code: failed.code, message: "Das ging nicht." } : path === "/api/auth/me" ? me : path.includes("/task-labels") ? stored : [];
      return Promise.resolve(new Response(JSON.stringify(body), { status: failed ? failed.status : 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/aufgaben"] }))} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Labels verwalten" }));
  await screen.findByRole("button", { name: "„Turniere“ löschen" });
}

const requests = (method: string) => vi.mocked(fetch).mock.calls.map(([input]) => input as Request).filter((r) => r.method === method);
const listLoads = () => requests("GET").filter((r) => r.url.endsWith("/task-labels")).length;
const taskLoads = () => requests("GET").filter((r) => new URL(r.url).pathname.endsWith("/tasks")).length;
const change = async (method: string) => {
  await waitFor(() => expect(requests(method)).toHaveLength(1));
  const request = requests(method)[0]!;
  const text = await request.clone().text();
  return { path: new URL(request.url).pathname.replace("/api/tenants/t1", ""), body: text ? (JSON.parse(text) as unknown) : undefined };
};
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("LabelsDialog", () => {
  it("creates a label and reloads the list", async () => {
    await open();
    const before = listLoads();
    fireEvent.change(screen.getByLabelText("Neues Label"), { target: { value: " Presse " } });
    click("Anlegen");
    expect(await change("POST")).toEqual({ path: "/task-labels", body: { name: "Presse" } });
    await waitFor(() => expect(listLoads()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.getByLabelText("Neues Label")).toHaveValue(""));
  });

  it("renames in place with the version", async () => {
    await open();
    click("„Turnier“ umbenennen");
    fireEvent.change(screen.getByLabelText("Neuer Name"), { target: { value: "Cup" } });
    const before = taskLoads();
    click("Speichern");
    expect(await change("PUT")).toEqual({ path: "/task-labels/l1", body: { version: 2, name: "Cup" } });
    await waitFor(() => expect(taskLoads()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.getByRole("button", { name: "„Turnier“ umbenennen" })).toHaveFocus());
  });

  it("asks with the number of tasks before merging", async () => {
    await open();
    click("„Turniere“ zusammenführen");
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Zusammenführen in" }));
    fireEvent.click(screen.getByRole("option", { name: "Turnier" }));
    expect(screen.getByText("„Turniere“ in „Turnier“ überführen? Das betrifft 7 Aufgaben im ganzen Verein.")).toBeInTheDocument();
    expect(requests("POST")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Überführen" })).toHaveAccessibleDescription(/^„Turniere“ in „Turnier“ überführen\?/);
    const before = taskLoads();
    click("Überführen");
    expect(await change("POST")).toEqual({ path: "/task-labels/l2/merge", body: { version: 3, intoId: "l1" } });
    await waitFor(() => expect(taskLoads()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.getByLabelText("Neues Label")).toHaveFocus());
  });

  it.each([
    ["Turniere", "Das betrifft 7 Aufgaben im ganzen Verein.", "l2"],
    ["Turnier", "Das betrifft 1 Aufgabe im ganzen Verein.", "l1"],
    ["Alt", "Keine Aufgabe trägt es.", "l3"],
  ])("asks before deleting %s", async (name, count, id) => {
    await open();
    click(`„${name}“ löschen`);
    expect(screen.getByText(`„${name}“ löschen? ${count}`)).toBeInTheDocument();
    expect(requests("DELETE")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Abbrechen" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Löschen" })).toHaveAccessibleDescription(`„${name}“ löschen? ${count}`);
    const before = taskLoads();
    click("Löschen");
    expect((await change("DELETE")).path).toBe(`/task-labels/${id}`);
    await waitFor(() => expect(taskLoads()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.getByLabelText("Neues Label")).toHaveFocus());
  });

  it.each(["cancel", "Escape"])("returns to the opener and drops the error on %s", async (way) => {
    await open({ status: 409, code: "conflict" });
    click("„Turnier“ umbenennen");
    click("Speichern");
    expect(await screen.findByText("Das ging nicht.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Speichern" })).toBeEnabled());
    if (way === "cancel") {
      click("Abbrechen");
    } else {
      fireEvent.keyDown(screen.getByLabelText("Neuer Name"), { key: "Escape" });
    }
    expect(screen.queryByText("Das ging nicht.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "„Turnier“ umbenennen" })).toHaveFocus();
  });

  it("cannot be left while a change is on its way", async () => {
    await open();
    click("„Turnier“ umbenennen");
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let finish = () => {};
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if ((input as Request).method === "PUT") {
        await new Promise<void>((resolve) => (finish = resolve));
      }
      return answer(input, init);
    });
    fireEvent.change(screen.getByLabelText("Neuer Name"), { target: { value: "Cup" } });
    click("Speichern");
    await waitFor(() => expect(screen.getByRole("button", { name: "Schließen" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Abbrechen" })).toBeDisabled();
    fireEvent.keyDown(screen.getByLabelText("Neuer Name"), { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByLabelText("Neuer Name")).toHaveValue("Cup");
    finish();
    await waitFor(() => expect(screen.getByRole("button", { name: "Schließen" })).toBeEnabled());
  });

  it("shows a conflict and reloads the labels", async () => {
    await open({ status: 409, code: "outdated" });
    const before = listLoads();
    click("„Turnier“ umbenennen");
    fireEvent.change(screen.getByLabelText("Neuer Name"), { target: { value: "Cup" } });
    click("Speichern");
    expect(await screen.findByText("Das ging nicht.")).toBeInTheDocument();
    await waitFor(() => expect(listLoads()).toBeGreaterThan(before));
    expect(screen.queryByLabelText("Neuer Name")).not.toBeInTheDocument();
  });

  it("can be closed at once when the server cannot be reached", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Neues Label"), { target: { value: "Presse" } });
    // The reload tries again several times and would keep the dialog all that time.
    vi.mocked(fetch).mockImplementation((input) => ((input as Request).method === "GET" ? new Promise(() => {}) : Promise.reject(new TypeError("Failed to fetch"))));
    click("Anlegen");
    expect(await screen.findByText(/Der Server ist gerade nicht erreichbar/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Schließen" })).toBeEnabled());
    expect(screen.getByLabelText("Neues Label")).toHaveValue("Presse");
  });
});
