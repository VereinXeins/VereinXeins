import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Mailbox, MailboxState, Me, UpdateMailboxRequest } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";

const saved: Mailbox = {
  version: 1,
  host: "smtp.office365.com",
  port: 587,
  username: "info@ttv.example",
  senderAddress: "info@ttv.example",
  senderName: "TTV",
};

function open(state: MailboxState, testError?: string) {
  const me: Me = {
    user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role: "admin", departments: [], modules: [] }],
  };
  const sent: UpdateMailboxRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      let status = 200;
      let body: unknown = pathname.endsWith("/auth/me") ? me : [];
      if (pathname.endsWith("/mailbox/test")) {
        if (testError) {
          status = 400;
          body = { code: "invalid", message: testError };
        } else {
          state.mailbox = { ...state.mailbox!, testedAt: "2026-12-28T10:00:00Z" };
          body = state.mailbox;
        }
      } else if (pathname.endsWith("/mailbox")) {
        if (input.method === "PUT") {
          const { password, ...change } = (await input.json()) as UpdateMailboxRequest;
          sent.push({ ...change, password });
          if (change.version === (state.mailbox?.version ?? 0)) {
            state.mailbox = { ...change, version: change.version + 1 };
            body = state.mailbox;
          } else {
            status = 409;
            body = { code: "outdated", message: "Inzwischen geändert." };
          }
        } else if (input.method === "DELETE") {
          state.mailbox = undefined;
          return new Response(null, { status: 204 });
        } else {
          body = state;
        }
      }
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/kanaele"] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { state, sent };
}

const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const dialog = async () => within(await screen.findByRole("dialog"));
type Dialog = Awaited<ReturnType<typeof dialog>>;
const fill = (d: Dialog, label: RegExp, value: string) => fireEvent.change(d.getByLabelText(label), { target: { value } });
const choose = async (d: Dialog, label: RegExp, option: string) => {
  fireEvent.mouseDown(d.getByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("MailboxCard", () => {
  it("sets up a mailbox at a known provider and tests it", async () => {
    const { sent } = open({ available: true });
    await click("Postfach einrichten");
    const d = await dialog();
    await choose(d, /Anbieter/, "Microsoft 365");
    expect(d.getByText(/Authentifiziertes SMTP/)).toBeInTheDocument();
    expect(d.queryByLabelText(/Server/)).not.toBeInTheDocument();
    fill(d, /E-Mail-Adresse/, "info@ttv.example");
    expect(d.getByRole("button", { name: "Speichern" })).toBeDisabled();
    fill(d, /Passwort/, "geheim");
    fireEvent.click(d.getByRole("button", { name: "Speichern" }));
    await closed();
    expect(sent).toEqual([{ ...saved, version: 0, password: "geheim" }]);

    expect(await screen.findByText(/Noch nicht getestet. Die Testmail geht an ada@example.org/)).toBeInTheDocument();
    await click("Testmail senden");
    expect(await screen.findByText(/Testmail verschickt am/)).toBeInTheDocument();
  });

  it("asks for the password again only if it could go to another server", async () => {
    const { sent } = open({ available: true, mailbox: saved });
    await click("Ändern");
    const d = await dialog();
    fill(d, /Absendername/, "Vorstand");
    expect(d.getByText("Leer lassen, wenn es gleich bleibt.")).toBeInTheDocument();
    await choose(d, /Anbieter/, "Anderer Anbieter");
    fill(d, /Server/, "smtp.other.example");
    expect(d.getByRole("button", { name: "Speichern" })).toBeDisabled();
    fill(d, /Server/, saved.host);
    fireEvent.click(d.getByRole("button", { name: "Speichern" }));
    await closed();
    expect(sent).toEqual([{ ...saved, senderName: "Vorstand" }]);
  });

  it("shows what someone else saved in the meantime", async () => {
    const { state, sent } = open({ available: true, mailbox: saved });
    await click("Ändern");
    const d = await dialog();
    state.mailbox = { ...saved, version: 2, senderName: "Geschäftsstelle" };
    fill(d, /Absendername/, "Vorstand");
    fireEvent.click(d.getByRole("button", { name: "Speichern" }));
    expect(await d.findByText("Absendername: Geschäftsstelle")).toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Trotzdem speichern" }));
    await closed();
    expect(sent.at(-1)?.version).toBe(2);
  });

  it("explains why a test mail failed", async () => {
    open({ available: true, mailbox: saved }, "Der Mailserver hat die Anmeldung abgelehnt.");
    await click("Testmail senden");
    expect(await screen.findByText("Der Mailserver hat die Anmeldung abgelehnt.")).toBeInTheDocument();
    expect(screen.getByText(/Noch nicht getestet/)).toBeInTheDocument();
  });

  it("removes a mailbox after asking", async () => {
    open({ available: true, mailbox: saved });
    await click("Entfernen");
    fireEvent.click((await dialog()).getByRole("button", { name: "Entfernen" }));
    await closed();
    expect(await screen.findByRole("button", { name: "Postfach einrichten" })).toBeInTheDocument();
  });

  it("says so if the server has no key", async () => {
    open({ available: false });
    expect(await screen.findByText(/noch keine Postfächer einrichten/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Postfach einrichten" })).not.toBeInTheDocument();
  });
});
