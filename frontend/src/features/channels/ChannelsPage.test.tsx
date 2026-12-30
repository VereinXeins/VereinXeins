import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, Role, TenantChannel, UpdateTenantChannelRequest } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const keys = ["email", "whatsapp", "signal", "website", "notice_board", "in_person"] as const;

function open(role: Role = "admin", ...permissions: string[]) {
  const grants = role === "admin" || permissions.length > 0 ? [granted("board", ...permissions)] : [];
  const me: Me = {
    user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
    tenants: [{ id: "t1", name: "TTV", kind: "club", role, admin: role === "admin", departments: grants.map((g) => g.department), grants, modules: [] }],
  };
  const channels: TenantChannel[] = keys.map((channel) => ({ channel, version: 1, used: false, note: "" }));
  const sent: { channel: string; body: UpdateTenantChannelRequest }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const { pathname } = new URL(input.url);
      let status = 200;
      let body: unknown = pathname.endsWith("/auth/me") ? me : pathname.endsWith("/channels") ? channels : pathname.endsWith("/mailbox") ? { available: true, microsoft: false } : [];
      if (input.method === "PUT") {
        const change = (await input.json()) as UpdateTenantChannelRequest;
        const channel = channels.find((c) => pathname.endsWith(`/channels/${c.channel}`))!;
        sent.push({ channel: channel.channel, body: change });
        if (change.version === channel.version) {
          Object.assign(channel, change, { version: channel.version + 1 });
          body = channel;
        } else {
          status = 409;
          body = { code: "outdated", message: "Inzwischen geändert." };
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
  return { router, channels, sent };
}

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

const requested = () => vi.mocked(fetch).mock.calls.map(([input]) => new URL((input as Request).url).pathname);

describe("ChannelsPage", () => {
  it("lets who manages channels switch them, without asking for the mailbox", async () => {
    const { channels } = open("contributor", "channels.manage");
    channels[0]!.used = true;
    expect(await screen.findByRole("switch", { name: "E-Mail nutzen" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Hinweis zu E-Mail ändern" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Postfach/ })).not.toBeInTheDocument();
    expect(requested()).not.toContain("/api/tenants/t1/mailbox");
  });

  it("offers who manages the mailbox only the mailbox", async () => {
    const { channels } = open("contributor", "mailbox.manage");
    channels[0]!.used = true;
    expect(await screen.findByRole("button", { name: "Postfach einrichten" })).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Hinweis/ })).not.toBeInTheDocument();
  });

  it("is closed to who has neither permission, admin or not", async () => {
    const { router } = open("admin", "audit.read");
    await waitFor(() => expect(router.state.location.pathname).not.toContain("kanaele"));
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("switches a channel on and keeps its note", async () => {
    const { channels, sent } = open();
    channels[1]!.note = "Gruppe Eltern";
    fireEvent.click(await screen.findByRole("switch", { name: "WhatsApp nutzen" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "WhatsApp nutzen" })).toBeChecked());
    expect(screen.getByRole("switch", { name: "Signal nutzen" })).not.toBeChecked();
    expect(sent).toEqual([{ channel: "whatsapp", body: { version: 1, used: true, note: "Gruppe Eltern" } }]);
  });

  it("saves a note and shows what someone else saved in the meantime", async () => {
    const { channels, sent } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Hinweis zu Aushang ändern" }));
    const dialog = within(await screen.findByRole("dialog"));
    Object.assign(channels[4]!, { version: 2, used: true, note: "Vereinsheim" });
    fireEvent.change(dialog.getByLabelText("Hinweis"), { target: { value: "Turnhalle" } });
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    expect(await dialog.findByText("Hinweis: Vereinsheim")).toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Trotzdem speichern" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Turnhalle")).toBeInTheDocument();
    // Only the note was edited here, so the switch stays as the other person left it.
    expect(sent.at(-1)).toEqual({ channel: "notice_board", body: { version: 2, used: true, note: "Turnhalle" } });
  });

  it("is closed to contributors", async () => {
    const { router } = open("contributor");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});
