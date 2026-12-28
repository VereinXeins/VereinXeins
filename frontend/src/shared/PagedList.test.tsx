import { fireEvent, render, screen } from "@testing-library/react";

import { Providers } from "../app/Providers";
import { PagedList } from "./PagedList";
import { usePages } from "./usePages";

function Numbers() {
  const pages = usePages(Array.from({ length: 60 }, (_, i) => i + 1));
  return (
    <Providers>
      <PagedList label="Zahlen" pager={pages.pager}>
        {pages.rows.join(" ")}
      </PagedList>
    </Providers>
  );
}

it("keeps the pager outside the scrolling list and starts every page at the top", () => {
  render(<Numbers />);
  const list = screen.getByRole("region", { name: "Zahlen" });
  const next = screen.getByRole("button", { name: "Zur nächsten Seite" });
  expect(list).not.toContainElement(next);
  list.scrollTop = 300;
  fireEvent.click(next);
  expect(list.scrollTop).toBe(0);
});
