import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Me, Survey, Tenant } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { dayFromToday } from "./deadline";

const draft: Survey = {
  id: "s1", version: 3, name: "Weihnachtsfeier", description: "Wir planen das Essen.", department: "sports",
  options: [{ id: "o1", label: "Ja" }, { id: "o2", label: "Nein" }], multipleChoice: false, mandatory: true, anonymous: false, targetGroups: ["passive"],
  status: "draft", responsible: { id: 1, displayName: "Sven" }, viewers: [], participants: 0, responded: 0,
};

function open(surveys: Survey[], access: Partial<Tenant> = {}) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", role: "contributor", departments: ["sports"], modules: ["surveys"], ...access };
  const me: Me = { user: { id: 1, username: "sven@example.org", displayName: "Sven", operator: false, mustChangePassword: false }, tenants: [tenant] };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname;
      const body = path.endsWith("/auth/me")
        ? me
        : path.endsWith("/surveys") && input.method === "GET"
          ? surveys
          : path.endsWith("/viewer-candidates")
            ? [{ id: 2, displayName: "Zoe" }]
            : path.includes("/surveys")
              ? draft
              : path.endsWith("/health")
                ? {}
                : [];
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient();
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/umfragen"] }))} />
    </Providers>,
  );
}

const sent = async (method: string) =>
  vi.mocked(fetch).mock.calls.map(([input]) => input as Request).find((r) => r.method === method)?.clone().json();
const dialogClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("SurveysPage", () => {
  it("creates a survey", async () => {
    open([]);
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage anlegen" }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Sommerfest" } });
    fireEvent.change(screen.getByLabelText(/Beschreibung/), { target: { value: "Wer kommt?" } });
    fireEvent.change(screen.getByLabelText(/^Antwortoption 1 \*|^Antwortoption 1$/), { target: { value: "Ja" } });
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Zielgruppen" }));
    fireEvent.click(screen.getByRole("option", { name: "Passive Mitglieder" }));
    const save = screen.getByRole("button", { name: "Speichern" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Antwortoption 2 \*|^Antwortoption 2$/), { target: { value: "Nein" } });
    fireEvent.click(screen.getByRole("switch", { name: "Anonym" }));
    expect(screen.getByRole("switch", { name: "Teilnahme ist Pflicht" })).toBeDisabled();
    fireEvent.click(save);
    await dialogClosed();
    expect(await sent("POST")).toEqual({
      name: "Sommerfest", description: "Wer kommt?", department: "sports", options: ["Ja", "Nein"], multipleChoice: false, mandatory: false, anonymous: true, targetGroups: ["passive"],
    });
  });

  it("starts with 14 days and refuses less than 8 for mandatory surveys", async () => {
    open([draft]);
    fireEvent.click(await screen.findByRole("button", { name: "Starten" }));
    const deadline = screen.getByLabelText(/Frist/);
    expect(deadline).toHaveValue(dayFromToday(14));
    fireEvent.change(deadline, { target: { value: dayFromToday(7) } });
    expect(screen.getByRole("button", { name: "Starten" })).toBeDisabled();
    fireEvent.change(deadline, { target: { value: dayFromToday(8) } });
    fireEvent.click(screen.getByRole("button", { name: "Starten" }));
    await dialogClosed();
    expect(await sent("POST")).toEqual({ version: 3, deadline: dayFromToday(8) });
  });

  it("only lets the access of a started survey be changed", async () => {
    open([{ ...draft, status: "running", deadline: "2027-01-20", participants: 12, responded: 5 }]);
    expect(await screen.findByText(/Antworten: 5 · Eingeladen: 12/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Starten" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bearbeiten" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zugriff" }));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Personen" }));
    fireEvent.click(await screen.findByRole("option", { name: "Zoe" }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await dialogClosed();
    expect(await sent("PUT")).toEqual({ version: 3, userIds: [2] });
  });

  it("is read-only for people with access", async () => {
    open([{ ...draft, responsible: { id: 2, displayName: "Zoe" } }], { departments: [] });
    expect(await screen.findByText("Weihnachtsfeier")).toBeInTheDocument();
    for (const name of ["Umfrage anlegen", "Starten", "Bearbeiten", "Zugriff"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("is hidden while the module is off", async () => {
    open([draft], { modules: [] });
    expect(await screen.findByRole("heading", { name: "Hallo Sven" })).toBeInTheDocument();
    expect(screen.queryByText("Umfragen")).not.toBeInTheDocument();
  });
});

describe("dayFromToday", () => {
  it("counts days in Germany", () => {
    expect(dayFromToday(0, new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-02");
    expect(dayFromToday(8, new Date("2027-03-26T22:30:00Z"))).toBe("2027-04-03");
  });
});
