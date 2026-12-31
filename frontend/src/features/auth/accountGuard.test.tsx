import { focusManager } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppQueryClient } from "../../app/queryClient";
import { createAppRouter } from "../../app/router";
import { nameExpectedAccount } from "./accountGuard";

const me = (id: number, displayName: string) => ({
  user: { id, version: 1, username: `${displayName}@example.org`, displayName, operator: false, mustChangePassword: false },
  tenants: [],
});

// Behaves like the server: one session for all tabs, and requests meant for another account are refused.
function openProfile(signedIn: ReturnType<typeof me> | null = me(2, "Berta"), at = "/profil") {
  const saved: string[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/setup") {
        return json(200, { required: false });
      }
      if (!signedIn) {
        return json(401, { code: "unauthenticated", message: "Bitte melde dich an." });
      }
      const expected = request.headers.get("X-Expected-Account");
      if (expected && expected !== String(signedIn.user.id)) {
        return json(409, { code: "account_changed", message: "Es wurde nichts gespeichert." });
      }
      if (request.method === "PUT") {
        saved.push(await request.text());
        return new Response(null, { status: 204 });
      }
      return pathname === "/api/auth/me" ? json(200, signedIn) : json(200, []);
    }),
  );
  const queryClient = createAppQueryClient((to) => void router.navigate({ to }));
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [at] }));
  const interceptor = client.interceptors.request.use(nameExpectedAccount(queryClient));
  cleanUp = () => client.interceptors.request.eject(interceptor);
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, saved, signInElsewhere: () => (signedIn = me(3, "Carla")), signOutElsewhere: () => (signedIn = null) };
}

let cleanUp = () => {};

const comeBackToTab = () =>
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => {
  cleanUp();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("a different account in another tab", () => {
  it("saves nothing and explains why", async () => {
    const { saved, signInElsewhere } = openProfile();
    fireEvent.change(await screen.findByLabelText(/Vor- und Nachname/), { target: { value: "Berta Neu" } });
    signInElsewhere();
    fireEvent.click(screen.getByRole("button", { name: "Name speichern" }));
    expect(await screen.findByRole("dialog", { name: "Anderes Konto angemeldet" })).toHaveTextContent("Diese Seite gehört noch zum Konto Berta.");
    expect(saved).toEqual([]);
  });

  it("is noticed when coming back to the tab", async () => {
    const { signInElsewhere } = openProfile();
    await screen.findByLabelText(/Vor- und Nachname/);
    signInElsewhere();
    comeBackToTab();
    expect(await screen.findByRole("dialog", { name: "Anderes Konto angemeldet" })).toBeInTheDocument();
  });

  it("stays signed in when this tab tries to sign out", async () => {
    const { signInElsewhere } = openProfile();
    const account = (await screen.findAllByRole("button", { name: "Konto Berta" }))[0]!;
    signInElsewhere();
    fireEvent.click(account);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Abmelden" }));
    expect(await screen.findByRole("dialog", { name: "Anderes Konto angemeldet" })).toBeInTheDocument();
  });

  it("leads to the login after signing out there", async () => {
    const { signOutElsewhere } = openProfile();
    await screen.findByLabelText(/Vor- und Nachname/);
    signOutElsewhere();
    comeBackToTab();
    expect(await screen.findByRole("button", { name: "Anmelden" })).toBeInTheDocument();
  });

  it("does not get in the way of the same account", async () => {
    const { saved } = openProfile();
    fireEvent.change(await screen.findByLabelText(/Vor- und Nachname/), { target: { value: "Berta Neu" } });
    fireEvent.click(screen.getByRole("button", { name: "Name speichern" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("remembers the page that a link opened while nobody was signed in", async () => {
  const { router } = openProfile(null, "/profil?karte=t1.a1");
  expect(await screen.findByRole("button", { name: "Anmelden" })).toBeInTheDocument();
  await waitFor(() => expect(router.state.location.search).toEqual({ redirect: "/profil?karte=t1.a1" }));
});
