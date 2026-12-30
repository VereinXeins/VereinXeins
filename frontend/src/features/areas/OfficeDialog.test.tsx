import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Me, Office, UpdateOfficeRequest } from "../../api/gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { createAppRouter } from "../../app/router";
import { granted } from "../../test-grants";

const me: Me = {
  user: { id: 1, version: 1, username: "ada@example.org", displayName: "Ada", operator: false, mustChangePassword: false },
  tenants: [{ id: "t1", name: "TTV", kind: "club", role: "admin", admin: true, departments: ["board"], grants: [granted("board")], modules: [] }],
};

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("OfficeDialog", () => {
  it("keeps the input and asks before replacing a change of someone else", async () => {
    let saved: Office = { id: 5, version: 1, areaId: 1, name: "Kasse" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        const respond = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
        if (input.method === "PUT") {
          const body = (await input.json()) as UpdateOfficeRequest;
          if (body.version !== saved.version) {
            return respond({ code: "outdated", message: "Inzwischen geändert." }, 409);
          }
          saved = { ...saved, version: saved.version + 1, name: body.name };
          return respond(saved);
        }
        if (path.endsWith("/auth/me")) return respond(me);
        if (path.endsWith("/offices")) return respond([saved]);
        if (path.endsWith("/areas")) return respond([{ id: 1, version: 1, name: "Jugend", active: true }]);
        return respond([]);
      }),
    );
    const queryClient = new QueryClient();
    render(
      <Providers queryClient={queryClient}>
        <RouterProvider router={createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/vereine/t1/bereiche"] }))} />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Kasse bearbeiten" }));
    saved = { ...saved, version: 2, name: "Finanzen" };

    fireEvent.change(screen.getByLabelText(/Bezeichnung/), { target: { value: "Kassenwart" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    const overwrite = await screen.findByRole("button", { name: "Trotzdem speichern" });
    expect(screen.getByText(/Finanzen/, { selector: "[role=dialog] *" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Bezeichnung/)).toHaveValue("Kassenwart");
    expect(saved.name).toBe("Finanzen");

    fireEvent.click(overwrite);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(saved.name).toBe("Kassenwart");
  });
});
