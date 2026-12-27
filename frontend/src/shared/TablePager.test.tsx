import { fireEvent, render, screen } from "@testing-library/react";

import { Providers } from "../app/Providers";
import { TablePager } from "./TablePager";
import { usePages } from "./usePages";

function Numbers({ count }: { count: number }) {
  const pages = usePages(Array.from({ length: count }, (_, i) => i + 1));
  return (
    <Providers>
      <output>{pages.rows.join(" ")}</output>
      <TablePager {...pages.pager} />
    </Providers>
  );
}

describe("paging a list", () => {
  it("shows no pager for short lists", () => {
    render(<Numbers count={10} />);
    expect(screen.queryByText(/Zeilen pro Seite/)).not.toBeInTheDocument();
  });

  it("moves through the pages and stays in range when the list shrinks", () => {
    const { rerender } = render(<Numbers count={60} />);
    expect(screen.getByText("1–25 von 60")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zur nächsten Seite" }));
    fireEvent.click(screen.getByRole("button", { name: "Zur nächsten Seite" }));
    expect(screen.getByText("51–60 von 60")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zur nächsten Seite" })).toBeDisabled();

    rerender(<Numbers count={30} />);
    expect(screen.getByRole("status")).toHaveTextContent("26 27 28 29 30");
  });
});
