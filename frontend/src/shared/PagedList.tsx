import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";

import { TablePager } from "./TablePager";

type Props = {
  label: string;
  pager?: ComponentProps<typeof TablePager>;
  // "card": the only list of a ListPage. "stack": the same, but every entry brings its own card.
  // "embedded": a list among other content, limited in height.
  variant?: "card" | "stack" | "embedded";
  children: ReactNode;
};

const column = { display: "flex", flexDirection: "column", minHeight: 0 };

export function PagedList({ label, pager, variant = "card", children }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const shown = `${pager?.page} ${pager?.size}`;
  const lastShown = useRef(shown);

  useEffect(() => {
    if (lastShown.current !== shown && scroller.current) {
      scroller.current.scrollTop = 0;
    }
    lastShown.current = shown;
  }, [shown]);

  const content = (
    <>
      <Box
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        data-scroll-restoration-id={label}
        sx={{
          minHeight: 0,
          overflow: "auto",
          // Lets positioned children, such as hidden labels, scroll along instead of stretching the page.
          position: "relative",
          "&:focus-visible": { outline: 2, outlineColor: "text.primary", outlineOffset: -2 },
          // Room for the shadows of the cards, which would be cut off otherwise.
          ...(variant === "stack" && { mx: -2, px: 2, pt: 0.5, pb: 3 }),
        }}
      >
        {children}
      </Box>
      {pager && (
        <Box sx={{ flexShrink: 0 }}>
          <TablePager {...pager} />
        </Box>
      )}
    </>
  );

  if (variant === "card") {
    return <Card sx={column}>{content}</Card>;
  }
  return <Box sx={{ ...column, ...(variant === "embedded" && { maxHeight: "min(60dvh, 560px)" }) }}>{content}</Box>;
}
