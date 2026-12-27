import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";

import type { AuditEntry } from "../../api/gen";
import { Providers } from "../../app/Providers";
import { AuditTable } from "./AuditTable";

const newestId = 30;
const entry = (id: number): AuditEntry => ({
  id,
  occurredAt: "2026-01-01T10:00:00Z",
  actorName: "Ada",
  action: "area.create",
  entityType: "area",
  summary: `Eintrag ${id}`,
  details: {},
});

describe("AuditTable", () => {
  it("pages forwards and back with cursors", async () => {
    const load = vi.fn(({ limit, before = newestId + 1 }: { limit: number; before?: number }) => {
      const ids = Array.from({ length: before - 1 }, (_, i) => before - 1 - i).slice(0, limit);
      const last = ids.at(-1) ?? 1;
      return Promise.resolve({ entries: ids.map(entry), nextBefore: last > 1 ? last : undefined });
    });
    render(
      <Providers queryClient={new QueryClient()}>
        <AuditTable scope="t1" load={load} />
      </Providers>,
    );

    expect(await screen.findByText("Eintrag 30")).toBeInTheDocument();
    expect(screen.getByText("1–25 von mehr als 25")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zur nächsten Seite" }));
    expect(await screen.findByText("Eintrag 5")).toBeInTheDocument();
    expect(screen.queryByText("Eintrag 6")).not.toBeInTheDocument();
    expect(screen.getByText("26–30 von 30")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zur vorherigen Seite" }));
    expect(await screen.findByText("Eintrag 30")).toBeInTheDocument();
  });
});
