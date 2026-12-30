import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Department, Me, Member } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const mia: Member = { id: "m1", version: 1, firstName: "Mia", lastName: "Fantasie", targetGroups: ["passive"], emailAllowed: true, active: true };

function open(departments: Department[]) {
  const me: Me = {
    user: { id: 1, version: 1, username: "vera@example.org", displayName: "Vera", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role: "contributor", admin: false, departments, grants: departments.map((d) => granted(d, d === "membership" ? "members.manage" : "members.read")), modules: [] }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname;
      const body = path.endsWith("/auth/me") ? me : path.endsWith("/members") && input.method === "GET" ? [mia] : path.endsWith("/health") ? {} : path.includes("/members") ? mia : [];
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient();
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/mitglieder"] }))} />
    </Providers>,
  );
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("MembersPage", () => {
  it("asks for a parent of active youths and sends the member", async () => {
    open(["membership"]);
    fireEvent.click(await screen.findByRole("button", { name: "Mitglied anlegen" }));
    fireEvent.change(screen.getByLabelText(/Vorname/), { target: { value: "Jan" } });
    fireEvent.change(screen.getByLabelText(/Nachname/), { target: { value: "Fantasie" } });
    fireEvent.click(screen.getByRole("button", { name: "Aktive Jugendliche" }));

    const save = screen.getByRole("button", { name: "Speichern" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Elternteil/), { target: { value: "Petra Fantasie" } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const post = vi.mocked(fetch).mock.calls.map(([input]) => input as Request).find((r) => r.method === "POST");
    expect(await post?.clone().json()).toEqual({ firstName: "Jan", lastName: "Fantasie", targetGroups: ["active_youth"], guardianName: "Petra Fantasie", emailAllowed: true });
  });

  it("offers e-mail as the preferred way only if mails are possible", async () => {
    open(["membership"]);
    fireEvent.click(await screen.findByRole("button", { name: "Mia Fantasie bearbeiten" }));
    const channel = screen.getByRole("combobox", { name: /Am liebsten/ });
    fireEvent.mouseDown(channel);
    expect(screen.getByRole("option", { name: "E-Mail" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("option", { name: "Keine Angabe" }));

    fireEvent.change(screen.getByLabelText("E-Mail-Adresse"), { target: { value: "mia@example.org" } });
    fireEvent.mouseDown(channel);
    fireEvent.click(screen.getByRole("option", { name: "E-Mail" }));
    expect(channel).toHaveTextContent("E-Mail");
    fireEvent.click(screen.getByRole("switch", { name: /darf Mails/ }));
    expect(channel).toHaveTextContent("Keine Angabe");
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const put = vi.mocked(fetch).mock.calls.map(([input]) => input as Request).find((r) => r.method === "PUT");
    expect(await put?.clone().json()).toEqual({
      version: 1,
      firstName: "Mia",
      lastName: "Fantasie",
      targetGroups: ["passive"],
      email: "mia@example.org",
      emailAllowed: false,
      active: true,
    });
  });

  it("is read-only for other departments", async () => {
    open(["sports"]);
    expect(await screen.findByText("Mia Fantasie")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mitglied anlegen" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /bearbeiten/ })).not.toBeInTheDocument();
  });

  it("is closed to accounts without a department", async () => {
    open([]);
    expect(await screen.findByRole("heading", { name: "Hallo Vera" })).toBeInTheDocument();
    expect(screen.queryByText("Mitglieder")).not.toBeInTheDocument();
  });
});
