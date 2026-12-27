import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { User } from "../../api/gen";
import { listOfficesQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { client } from "../../api/gen/client.gen";
import { Providers } from "../../app/Providers";
import { UserDialog } from "./UserDialog";

const user: User = {
  id: 7,
  username: "berta",
  displayName: "Berta",
  role: "contributor",
  active: true,
  mustChangePassword: false,
  areaIds: [],
  createdAt: "2026-12-27T10:00:00Z",
};

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("UserDialog", () => {
  it("warns about lost offices and refreshes them after deactivating", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ...user, active: false }), { headers: { "Content-Type": "application/json" } }))),
    );
    const queryClient = new QueryClient();
    const officesKey = listOfficesQueryKey({ path: { areaId: 1 } });
    queryClient.setQueryData(officesKey, []);
    const onClose = vi.fn();
    render(
      <Providers queryClient={queryClient}>
        <UserDialog user={user} areas={[]} onClose={onClose} onCreated={vi.fn()} />
      </Providers>,
    );

    expect(screen.queryByText(/verliert ihre Ämter/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Konto aktiv"));
    expect(screen.getByText(/verliert ihre Ämter/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(queryClient.getQueryState(officesKey)?.isInvalidated).toBe(true);
  });
});
