import { fireEvent, render, screen } from "@testing-library/react";

import { Providers } from "../app/Providers";
import { ColorModeToggle } from "./ColorModeToggle";

const scheme = () => document.documentElement.getAttribute("data-color-scheme");

describe("ColorModeToggle", () => {
  beforeEach(() => localStorage.clear());

  it("follows the device until a mode is chosen", () => {
    render(<ColorModeToggle />, { wrapper: Providers });
    expect(screen.getByRole("button", { name: "Wie Gerät" })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches the page and remembers the choice", () => {
    const { unmount } = render(<ColorModeToggle />, { wrapper: Providers });
    fireEvent.click(screen.getByRole("button", { name: "Dunkel" }));
    expect(scheme()).toBe("dark");
    // index.html reads this key before React starts.
    expect(localStorage.getItem("mui-mode")).toBe("dark");

    unmount();
    render(<ColorModeToggle />, { wrapper: Providers });
    expect(screen.getByRole("button", { name: "Dunkel" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Hell" }));
    expect(scheme()).toBe("light");
  });
});
