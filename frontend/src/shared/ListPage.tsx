import Box from "@mui/material/Box";
import type { ComponentProps, ReactNode } from "react";

import { PageHeader } from "./PageHeader";

type Props = Omit<ComponentProps<typeof PageHeader>, "compact"> & {
  /** Uses the full width of large windows, for boards. */
  wide?: boolean;
  children: ReactNode;
};

// Fills the window, so that only the list inside scrolls. Windows too low for that scroll as a whole.
export function ListPage({ children, wide, ...header }: Props) {
  return (
    <Box
      data-wide={wide}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        "@media (min-height: 500px)": { height: "calc(100dvh - var(--page-inset))" },
      }}
    >
      <PageHeader compact {...header} />
      {children}
    </Box>
  );
}
