import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { ConnectMicrosoftRequest, Mailbox, MailboxState, Me, TenantChannel, UpdateMailboxRequest, UpdateTenantChannelRequest } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import * as microsoftLogin from "./microsoftLogin";
import { granted } from "../../test-grants";

const saved: Mailbox = {
  version: 1,
  kind: "smtp",
  loginLost: false,
  host: "smtp.office365.com",
  port: 587,
  username: "info@ttv.example",
  senderAddress: "info@ttv.example",
  senderName: "TTV",
};

const input = { version: saved.version, host: saved.host, port: saved.port, username: saved.username, senderAddress: saved.senderAddress, senderName: saved.senderName };
const connected: Mailbox = { version: 2, kind: "microsoft", loginLost: false, senderAddress: "info@ttv.example", senderName: "TTV (Microsoft)" };

type Options = { testError?: string; connectError?: string; used?: boolean; at?: string };

function open(given: Omit<MailboxState, "microsoft"> & { microsoft?: boolean }, { testError, connectError, used = true, at = "/vereine/t1/kanaele" }: Options = {}) {
  const state: MailboxState = { microsoft: false, ...given };
  const connections: ConnectMicrosoftRequest[] = [];
  const email: TenantChannel = { channel: "email", version: 1, used, note: "" };
  const me: Me = {
    user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role: "admin", admin: true, departments: ["board"], grants: [granted("board")], modules: [] }],
  };
  const sent: UpdateMailboxRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      let status = 200;
      let body: unknown = pathname.endsWith("/auth/me") ? me : [];
      if (pathname.endsWith("/channels")) {
        body = [email];
      } else if (pathname.endsWith("/channels/email")) {
        Object.assign(email, (await input.json()) as UpdateTenantChannelRequest, { version: email.version + 1 });
        body = email;
      } else if (pathname.endsWith("/mailbox/microsoft/login")) {
        body = { url: "https://login.example/authorize" };
      } else if (pathname.endsWith("/mailbox/microsoft")) {
        connections.push((await input.json()) as ConnectMicrosoftRequest);
        if (connectError) {
          status = 400;
          body = { code: "invalid", message: connectError };
        } else {
          state.mailbox = connected;
          body = connected;
        }
      } else if (pathname.endsWith("/mailbox/test")) {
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
            state.mailbox = { ...change, kind: "smtp", loginLost: false, version: change.version + 1 };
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
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [at] }));
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { state, sent, connections, router };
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
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("MailboxDialog", () => {
  it("opens when e-mail is switched on and leads to the test mail", async () => {
    const { sent } = open({ available: true }, { used: false });
    const toggle = await screen.findByRole("switch", { name: "E-Mail nutzen" });
    expect(screen.queryByRole("button", { name: "Postfach einrichten" })).not.toBeInTheDocument();
    fireEvent.click(toggle);
    const d = await dialog();
    await choose(d, /Anbieter/, "Microsoft 365");
    expect(d.getByText(/Authentifiziertes SMTP/)).toBeInTheDocument();
    expect(d.queryByLabelText(/Server/)).not.toBeInTheDocument();
    fill(d, /E-Mail-Adresse/, "info@ttv.example");
    expect(d.getByRole("button", { name: "Speichern" })).toBeDisabled();
    fill(d, /Passwort/, "geheim");
    fireEvent.click(d.getByRole("button", { name: "Speichern" }));

    expect(await d.findByText(/Noch nicht getestet. Die Testmail geht an ada@example.org/)).toBeInTheDocument();
    expect(sent).toEqual([{ ...input, version: 0, password: "geheim" }]);
    fireEvent.click(d.getByRole("button", { name: "Testmail senden" }));
    expect(await d.findByText(/Testmail verschickt am/)).toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Schließen" }));
    await closed();
    expect(screen.getByText("Postfach: info@ttv.example")).toBeInTheDocument();
  });

  it("can be skipped and done later", async () => {
    open({ available: true }, { used: false });
    fireEvent.click(await screen.findByRole("switch", { name: "E-Mail nutzen" }));
    fireEvent.click((await dialog()).getByRole("button", { name: "Abbrechen" }));
    await closed();
    expect(screen.getByRole("switch", { name: "E-Mail nutzen" })).toBeChecked();
    expect(screen.getByText("Postfach: noch nicht eingerichtet")).toBeInTheDocument();
    await click("Postfach einrichten");
    await dialog();
  });

  it("does not open again if there already is a mailbox", async () => {
    open({ available: true, mailbox: saved }, { used: false });
    const toggle = await screen.findByRole("switch", { name: "E-Mail nutzen" });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks for the password again only if it could go to another server", async () => {
    const { sent } = open({ available: true, mailbox: saved });
    await click("Postfach bearbeiten");
    const d = await dialog();
    fireEvent.click(d.getByRole("button", { name: "Ändern" }));
    fill(d, /Absendername/, "Vorstand");
    expect(d.getByText("Leer lassen, wenn es gleich bleibt.")).toBeInTheDocument();
    await choose(d, /Anbieter/, "Anderer Anbieter");
    fill(d, /Server/, "smtp.other.example");
    expect(d.getByRole("button", { name: "Speichern" })).toBeDisabled();
    fill(d, /Server/, saved.host!);
    fireEvent.click(d.getByRole("button", { name: "Speichern" }));
    expect(await d.findByText("Vorstand")).toBeInTheDocument();
    expect(sent).toEqual([{ ...input, senderName: "Vorstand" }]);
  });

  it("shows what someone else saved in the meantime", async () => {
    const { state, sent } = open({ available: true, mailbox: saved });
    await click("Postfach bearbeiten");
    const d = await dialog();
    fireEvent.click(d.getByRole("button", { name: "Ändern" }));
    state.mailbox = { ...saved, version: 2, senderName: "Geschäftsstelle" };
    fill(d, /Absendername/, "Vorstand");
    fireEvent.click(d.getByRole("button", { name: "Speichern" }));
    expect(await d.findByText("Absendername: Geschäftsstelle")).toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Trotzdem speichern" }));
    await d.findByRole("button", { name: "Testmail senden" });
    expect(sent.at(-1)?.version).toBe(2);
  });

  it("explains why a test mail failed", async () => {
    open({ available: true, mailbox: saved }, { testError: "Der Mailserver hat die Anmeldung abgelehnt." });
    await click("Postfach bearbeiten");
    const d = await dialog();
    fireEvent.click(d.getByRole("button", { name: "Testmail senden" }));
    expect(await d.findByText("Der Mailserver hat die Anmeldung abgelehnt.")).toBeInTheDocument();
    expect(d.getByText(/Noch nicht getestet/)).toBeInTheDocument();
  });

  it("says when the mail server no longer accepts the password", async () => {
    open({ available: true, mailbox: { ...saved, loginLost: true } });
    expect(await screen.findByText("Postfach: info@ttv.example (Anmeldung abgelehnt)")).toBeInTheDocument();
    await click("Postfach bearbeiten");
    const d = await dialog();
    expect(d.getByText(/Prüfe das Passwort/)).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Ändern" })).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Testmail senden" })).toBeInTheDocument();
  });

  it("removes a mailbox after asking", async () => {
    open({ available: true, mailbox: saved });
    await click("Postfach bearbeiten");
    const d = await dialog();
    fireEvent.click(d.getByRole("button", { name: "Entfernen" }));
    expect(d.getByText("Postfach entfernen?")).toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Entfernen" }));
    await closed();
    expect(await screen.findByRole("button", { name: "Postfach einrichten" })).toBeInTheDocument();
  });

  it("does not offer a mailbox if the server has no key", async () => {
    open({ available: false }, { used: false });
    const toggle = await screen.findByRole("switch", { name: "E-Mail nutzen" });
    fireEvent.click(toggle);
    expect(await screen.findByText(/auf diesem Server noch nicht einrichten/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Postfach einrichten" })).not.toBeInTheDocument();
  });
});

describe("connecting with Microsoft", () => {
  it("is offered instead of a password and leads to Microsoft", async () => {
    const leave = vi.spyOn(microsoftLogin, "goToMicrosoft").mockImplementation(() => undefined);
    const { router } = open({ available: true, microsoft: true });
    await click("Postfach einrichten");
    const d = await dialog();
    await choose(d, /Anbieter/, "Microsoft 365");
    expect(d.queryByLabelText(/Passwort/)).not.toBeInTheDocument();
    expect(d.queryByLabelText(/E-Mail-Adresse/)).not.toBeInTheDocument();

    fireEvent.click(d.getByRole("button", { name: "Stattdessen mit Passwort anmelden" }));
    expect(d.getByLabelText(/Passwort/)).toBeInTheDocument();
    expect(d.getByText(/Authentifiziertes SMTP/)).toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Lieber mit Microsoft verbinden" }));

    fireEvent.click(d.getByRole("button", { name: "Mit Microsoft verbinden" }));
    await waitFor(() => expect(leave).toHaveBeenCalledWith("https://login.example/authorize", router.state.location));
  });

  it("keeps the way with a password for other providers", async () => {
    open({ available: true, microsoft: true });
    await click("Postfach einrichten");
    const d = await dialog();
    await choose(d, /Anbieter/, "IONOS");
    expect(d.getByLabelText(/Passwort/)).toBeInTheDocument();
    expect(d.queryByRole("button", { name: /Microsoft/ })).not.toBeInTheDocument();
  });

  it("comes back to where it began, with the test mail as next step", async () => {
    sessionStorage.setItem("mailbox-return-path", "/vereine/t1/einrichtung?schritt=kanaele");
    const { connections, router } = open({ available: true, microsoft: true }, { at: "/postfach/microsoft?code=abc&state=t1.xyz" });
    const d = await dialog();
    expect(await d.findByRole("button", { name: "Testmail senden" })).toBeInTheDocument();
    expect(d.getByText(/mit Microsoft verbunden/)).toBeInTheDocument();
    expect(connections).toEqual([{ code: "abc", state: "t1.xyz" }]);
    expect(router.state.location.href).toBe("/vereine/t1/einrichtung?schritt=kanaele");
    fireEvent.click(d.getByRole("button", { name: "Schließen" }));
    await closed();
    await waitFor(() => expect(router.state.location.state.showMailbox).toBeUndefined());
    expect(router.state.location.href).toBe("/vereine/t1/einrichtung?schritt=kanaele");
  });

  it("does not lead to another club or site", async () => {
    sessionStorage.setItem("mailbox-return-path", "//evil.example/vereine/t1/");
    const { router } = open({ available: true, microsoft: true }, { at: "/postfach/microsoft?code=abc&state=t1.xyz" });
    await dialog();
    expect(router.state.location.pathname).toBe("/vereine/t1/kanaele");
  });

  it("explains a login that was cancelled or refused", async () => {
    const { connections } = open({ available: true, microsoft: true }, { at: "/postfach/microsoft?error=access_denied&error_description=AADSTS65004&state=t1.xyz" });
    expect(await screen.findByText(/abgebrochen oder abgelehnt/)).toBeInTheDocument();
    expect(screen.queryByText(/AADSTS/)).not.toBeInTheDocument();
    expect(connections).toEqual([]);
    await click("Zurück zum Postfach");
    expect((await dialog()).getByText("Postfach einrichten")).toBeInTheDocument();
  });

  it("shows why connecting failed", async () => {
    open({ available: true, microsoft: true }, { at: "/postfach/microsoft?code=abc&state=t1.xyz", connectError: "Die Anmeldung ist abgelaufen." });
    expect(await screen.findByText("Die Anmeldung ist abgelaufen.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zurück zum Postfach" })).toBeInTheDocument();
  });

  it("asks to connect again once the login is lost", async () => {
    open({ available: true, microsoft: true, mailbox: { ...connected, loginLost: true } });
    expect(await screen.findByText("Postfach: info@ttv.example (muss neu verbunden werden)")).toBeInTheDocument();
    await click("Postfach bearbeiten");
    const d = await dialog();
    expect(d.queryByRole("button", { name: "Testmail senden" })).not.toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Neu verbinden" }));
    expect(d.getByRole("button", { name: "Mit Microsoft verbinden" })).toBeInTheDocument();
  });
});
