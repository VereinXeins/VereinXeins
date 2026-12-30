import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Department, ImportMembersRequest, Me, MemberImportResult } from "../../../api/gen";
import { client } from "../../../api/gen/client.gen";
import { Providers } from "../../../app/Providers";
import { createAppRouter } from "../../../app/router";
import { granted } from "../../../test-grants";

const sent: ImportMembersRequest[] = [];

function answer({ dryRun, rows }: ImportMembersRequest): MemberImportResult[] {
  return rows.map(({ line, firstName, email }) =>
    firstName === "Mia" || (firstName === "Eva" && !dryRun) ? { line, status: "existing", reason: "Gibt es schon." } : email === "kaputt" ? { line, status: "invalid", reason: "E-Mail-Adresse ist ungültig." } : { line, status: "new" },
  );
}

function open(departments: Department[] = ["membership"]) {
  const me: Me = {
    user: { id: 1, version: 1, username: "vera@example.org", displayName: "Vera", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role: "contributor", admin: false, departments, grants: departments.map((d) => granted(d, d === "membership" ? "members.manage" : "members.read")), modules: [] }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const path = new URL(input.url).pathname;
      let body: unknown = path.endsWith("/auth/me") ? me : path.endsWith("/health") ? {} : [];
      if (path.endsWith("/members/import")) {
        const request = (await input.clone().json()) as ImportMembersRequest;
        sent.push(request);
        body = answer(request);
      }
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient();
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/mitglieder"] }))} />
    </Providers>,
  );
}

async function choose(text: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Mitglieder importieren" }));
  fireEvent.change(screen.getByLabelText("Datei mit Mitgliedern"), { target: { files: [new File([text], "liste.csv")] } });
}

function pick(field: string, column: string) {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: new RegExp(`^${field}`) }));
  fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: column }));
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => {
  sent.length = 0;
  vi.unstubAllGlobals();
});

describe("ImportDialog", () => {
  it("previews the rows and saves only after the confirmation", async () => {
    open();
    await choose("Vorname;Nachname;E-Mail;Telefon\nMia;Fantasie;;\nJan;Fantasie;jan@example.org;1711\nUwe;Fantasie;kaputt;\n");
    fireEvent.click(await screen.findByRole("button", { name: "Weiter" }));

    const problems = await screen.findByRole("region", { name: "Mit Fehler" });
    expect(within(problems).getByRole("row", { name: "4 Uwe Fantasie E-Mail-Adresse ist ungültig." })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Gibt es schon" })).getByText("Mia Fantasie")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Werden angelegt" })).getByText("jan@example.org · 1711")).toBeInTheDocument();
    expect(screen.getByText(/1 Telefonnummer beginnt nicht mit 0/)).toBeInTheDocument();
    expect(sent.map((r) => r.dryRun)).toEqual([true]);

    fireEvent.click(screen.getByRole("button", { name: "1 Mitglied importieren" }));
    expect(await screen.findByText("1 Mitglied wurde angelegt.")).toBeInTheDocument();
    expect(sent.map((r) => r.dryRun)).toEqual([true, false]);
    expect(sent[1]?.rows.map((r) => r.firstName)).toEqual(["Jan"]);
    expect(screen.getByRole("region", { name: "Gibt es schon" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Mit Fehler" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("reports what was really saved if someone else was faster", async () => {
    open();
    await choose("Vorname;Nachname\nEva;Fantasie\nJan;Fantasie\n");
    fireEvent.click(await screen.findByRole("button", { name: "Weiter" }));
    fireEvent.click(await screen.findByRole("button", { name: "2 Mitglieder importieren" }));
    expect(await screen.findByRole("button", { name: "Fertig" })).toBeInTheDocument();
    expect(screen.getByText("1 Mitglied wurde angelegt.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Gibt es schon" })).getByText("Eva Fantasie")).toBeInTheDocument();
  });

  it("lets the user assign columns without known headings", async () => {
    open();
    await choose("Voornaam;Achternaam\nJan;Fantasie\n");
    const next = await screen.findByRole("button", { name: "Weiter" });
    expect(next).toBeDisabled();
    fireEvent.click(screen.getByRole("switch", { name: "Zeile 1 enthält Überschriften, keine Person" }));
    pick("Vorname", "Achternaam");
    pick("Nachname", "Achternaam");
    expect(next).toBeDisabled();
    pick("Vorname", "Voornaam");
    fireEvent.click(next);

    expect(await screen.findByRole("button", { name: "1 Mitglied importieren" })).toBeEnabled();
    expect(sent[0]?.rows).toEqual([{ line: 2, firstName: "Jan", lastName: "Fantasie", email: "", phone: "", guardianName: "", targetGroups: [] }]);
  });

  it("explains an unreadable file and refuses too many rows", async () => {
    open();
    await choose("\0\0");
    expect(await screen.findByText(/keine Tabelle/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Datei mit Mitgliedern"), { target: { files: [new File(["Vorname;Nachname\n" + "Jan;Fantasie\n".repeat(2001)], "liste.csv")] } });
    expect(await screen.findByText(/2\.001 Zeilen/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Weiter" })).toBeDisabled();
  });

  it("is offered only to those who may add members", async () => {
    open(["sports"]);
    expect(await screen.findByText("Noch keine Mitglieder angelegt")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mitglieder importieren" })).not.toBeInTheDocument();
  });
});
