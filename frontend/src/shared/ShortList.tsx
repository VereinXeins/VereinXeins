import Button from "@mui/material/Button";
import List from "@mui/material/List";
import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";

type Props = { children: ReactNode[]; shown: number; moreLabel: string };

// Shows the first rows; the rest opens in place, so nobody has to leave the page.
export function ShortList({ children, shown, moreLabel }: Props) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);

  const toggle = () => {
    flushSync(() => setAll(!all));
    if (!all) {
      // The new rows are above the button, where the keyboard would skip them.
      list.current?.querySelectorAll("a")[shown]?.focus();
    }
  };

  return (
    <>
      <List ref={list} disablePadding sx={{ mx: -1.5 }}>
        {all ? children : children.slice(0, shown)}
      </List>
      {children.length > shown && (
        <Button variant="outlined" size="large" aria-expanded={all} onClick={toggle} sx={{ mt: 2 }}>
          {all ? "Weniger anzeigen" : moreLabel}
        </Button>
      )}
    </>
  );
}
