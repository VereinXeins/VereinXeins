import { Blob as NodeBlob } from "node:buffer";

import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Me, TenantOverview } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { squarePicture } from "./squarePicture";

vi.mock("./squarePicture", () => ({ squarePicture: vi.fn() }));

const club: TenantOverview = {
  tenant: { id: "t1", name: "TTV Musterhausen", kind: "club", role: "contributor", departments: ["finance", "youth"], modules: [] },
  areas: [],
  offices: [{ id: 1, name: "Kasse", areaName: "Jugend", deputy: true }],
};

const account: Me = {
  user: { id: 2, version: 1, username: "berta@example.org", displayName: "Berta Beispiel", operator: false, mustChangePassword: false },
  tenants: [club.tenant],
};

type Reply = { status: number; body?: unknown };

// A small server: changes to `me` show up in the next request, like in the real API.
function openProfile(path = "/profil") {
  let me = structuredClone(account);
  const calls: { method: string; path: string; body: string }[] = [];
  const replies: Record<string, (body: string) => Reply> = {
    "GET /api/auth/me": () => ({ status: 200, body: me }),
    "GET /api/overview": () => ({ status: 200, body: [club] }),
    "GET /api/health": () => ({ status: 200, body: { status: "ok", database: "ok" } }),
    "PUT /api/auth/display-name": (body) => {
      me = { ...me, user: { ...me.user, version: me.user.version + 1, displayName: (JSON.parse(body) as { displayName: string }).displayName } };
      return { status: 204 };
    },
    "PUT /api/auth/picture": () => {
      me = { ...me, user: { ...me.user, pictureUpdatedAt: "2026-12-28T10:00:00Z" } };
      return { status: 204 };
    },
    "DELETE /api/auth/picture": () => {
      me = { ...me, user: { ...me.user, pictureUpdatedAt: undefined } };
      return { status: 204 };
    },
    "PUT /api/auth/password": () => {
      me = { ...me, user: { ...me.user, mustChangePassword: false } };
      return { status: 204 };
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url);
      const body = await request.text();
      calls.push({ method: request.method, path: pathname, body });
      if (request.method === "GET" && pathname === "/api/auth/picture") {
        const type = "image/jpeg";
        // The FileReader of jsdom accepts only its own Blob, not the one of Node's Response.
        return Object.assign(new Response("bild", { headers: { "Content-Type": type } }), { blob: () => Promise.resolve(new Blob(["bild"], { type })) });
      }
      const reply = replies[`${request.method} ${pathname}`]?.(body) ?? { status: 404, body: { code: "not_found", message: "Nicht gefunden." } };
      return new Response(reply.status === 204 ? null : JSON.stringify(reply.body), {
        status: reply.status,
        headers: reply.status === 204 ? {} : { "Content-Type": "application/json" },
      });
    }),
  );
  const router = createAppRouter(new QueryClient({ defaultOptions: { queries: { retry: false } } }), createMemoryHistory({ initialEntries: [path] }));
  return {
    calls,
    replies,
    router,
    changeUser: (change: Partial<Me["user"]>) => (me = { ...me, user: { ...me.user, ...change } }),
    show: () =>
      render(
        <Providers queryClient={router.options.context.queryClient}>
          <RouterProvider router={router} />
        </Providers>,
      ),
  };
}

const choosePicture = async () =>
  fireEvent.change(await screen.findByLabelText("Bilddatei"), { target: { files: [new File(["foto"], "foto.jpg", { type: "image/jpeg" })] } });

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
// Vitest cannot send the Blob of jsdom.
beforeEach(() => {
  vi.mocked(squarePicture).mockResolvedValue(new NodeBlob(["klein"], { type: "image/jpeg" }) as Blob);
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("ProfilePage", () => {
  it("is reached from the user menu", async () => {
    const { show, router } = openProfile("/");
    show();
    fireEvent.click((await screen.findAllByRole("button", { name: "Konto Berta Beispiel" }))[0]!);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Mein Profil" }));
    expect(await screen.findByRole("heading", { name: "Mein Profil" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/profil");
  });

  it("shows the login name and the own clubs", async () => {
    openProfile().show();
    expect(await screen.findByText(/Damit meldest du dich an/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /E-Mail/ })).not.toBeInTheDocument();
    expect(await screen.findByText("Rolle: Zuarbeit")).toBeInTheDocument();
    expect(screen.getByText("Ressorts: Finanzen, Jugend")).toBeInTheDocument();
    expect(screen.getByText("Ämter: Kasse (Vertretung, Jugend)")).toBeInTheDocument();
  });

  it("calls an old login name by its name", async () => {
    const { show, changeUser } = openProfile();
    changeUser({ username: "berta" });
    show();
    expect(await screen.findByRole("heading", { name: "Dein Anmeldename" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Deine E-Mail-Adresse" })).not.toBeInTheDocument();
  });

  it("starts over when another account signed in meanwhile", async () => {
    const { show, router, changeUser } = openProfile();
    show();
    fireEvent.change(await screen.findByLabelText(/Vor- und Nachname/), { target: { value: "Berta Neu" } });
    changeUser({ id: 3, displayName: "Carla" });
    await act(() => router.options.context.queryClient.invalidateQueries({ queryKey: ["me"] }));
    await waitFor(() => expect(screen.getByLabelText(/Vor- und Nachname/)).toHaveValue("Carla"));
  });

  it("keeps the saved name if the account cannot be loaded again", async () => {
    const { replies, show } = openProfile();
    show();
    fireEvent.change(await screen.findByLabelText(/Vor- und Nachname/), { target: { value: "Berta Neu" } });
    replies["GET /api/auth/me"] = () => ({ status: 500, body: { code: "internal", message: "Interner Fehler." } });
    fireEvent.click(screen.getByRole("button", { name: "Name speichern" }));
    expect(await screen.findByText("Dein Name wurde gespeichert.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Vor- und Nachname/)).toHaveValue("Berta Neu");
  });

  it("saves the name twice in a row", async () => {
    const { calls, show } = openProfile();
    show();
    for (const [i, name] of ["Berta Neu", "Berta Neuer"].entries()) {
      fireEvent.change(await screen.findByLabelText(/Vor- und Nachname/), { target: { value: name } });
      expect(screen.queryByText("Dein Name wurde gespeichert.")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Name speichern" }));
      expect(await screen.findByText("Dein Name wurde gespeichert.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: `Konto ${name}` })).toBeInTheDocument();
      expect(JSON.parse(calls.findLast((c) => c.method === "PUT")!.body)).toEqual({ version: i + 1, displayName: name });
    }
  });

  it("shows the current name if someone else changed it", async () => {
    const { calls, replies, show, changeUser } = openProfile();
    show();
    fireEvent.change(await screen.findByLabelText(/Vor- und Nachname/), { target: { value: "Berta Neu" } });
    const accept = replies["PUT /api/auth/display-name"]!;
    replies["PUT /api/auth/display-name"] = () => ({ status: 409, body: { code: "outdated", message: "Inzwischen geändert." } });
    changeUser({ version: 5, displayName: "Berta vom Admin" });
    fireEvent.click(screen.getByRole("button", { name: "Name speichern" }));
    expect(await screen.findByText("Name: Berta vom Admin")).toBeInTheDocument();
    expect(screen.getByLabelText(/Vor- und Nachname/)).toHaveValue("Berta Neu");

    replies["PUT /api/auth/display-name"] = accept;
    fireEvent.click(screen.getByRole("button", { name: "Trotzdem speichern" }));
    expect(await screen.findByText("Dein Name wurde gespeichert.")).toBeInTheDocument();
    expect(JSON.parse(calls.findLast((c) => c.method === "PUT")!.body)).toEqual({ version: 5, displayName: "Berta Neu" });
  });

  it("uploads the shrunken picture, shows it in the menu as well and removes it", async () => {
    const { calls, show } = openProfile();
    show();
    await choosePicture();
    expect(await screen.findByText("Dein Bild wurde gespeichert.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")).toEqual({ method: "PUT", path: "/api/auth/picture", body: "klein" });
    const menu = screen.getByRole("button", { name: "Konto Berta Beispiel" });
    await waitFor(() => expect(within(menu).getByRole("img")).toHaveAttribute("src", expect.stringMatching(/^data:image\/jpeg;base64,/)));

    fireEvent.click(screen.getByRole("button", { name: "Bild entfernen" }));
    expect(await screen.findByText("Dein Bild wurde entfernt.")).toBeInTheDocument();
    expect(within(menu).queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bild auswählen" })).toBeInTheDocument();
  });

  it("explains when a file is not a readable picture", async () => {
    vi.mocked(squarePicture).mockRejectedValue(new Error("not an image"));
    const { calls, show } = openProfile();
    show();
    await choosePicture();
    expect(await screen.findByText(/lässt sich nicht öffnen/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  const changePassword = (current: RegExp) => {
    fireEvent.change(screen.getByLabelText(current), { target: { value: "altes-passwort" } });
    fireEvent.change(screen.getByLabelText(/^Neues Passwort \*?$|^Neues Passwort$/), { target: { value: "neues-passwort" } });
    fireEvent.change(screen.getByLabelText(/Neues Passwort wiederholen/), { target: { value: "neues-passwort" } });
    fireEvent.click(screen.getByRole("button", { name: "Passwort ändern" }));
  };

  it("changes the password on the page", async () => {
    const { show, router } = openProfile();
    show();
    await screen.findByLabelText(/Bisheriges Passwort/);
    changePassword(/Bisheriges Passwort/);
    expect(await screen.findByText("Dein Passwort wurde geändert.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/profil");
  });

  it("keeps the forced password change separate", async () => {
    const { show, router, changeUser } = openProfile();
    changeUser({ mustChangePassword: true });
    show();
    await screen.findByLabelText(/Vorläufiges Passwort/);
    expect(router.state.location.pathname).toBe("/passwort");
    fireEvent.click(screen.getByRole("button", { name: "Konto Berta Beispiel" }));
    expect(await screen.findByRole("menuitem", { name: "Abmelden" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Mein Profil" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    changePassword(/Vorläufiges Passwort/);
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});
