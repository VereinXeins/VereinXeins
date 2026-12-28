import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";

export type Entry = { key: number; title: string; text?: string; action?: ReactNode };

export function EntryList({ label, entries }: { label: string; entries: Entry[] }) {
  const pages = usePages(entries, 10);
  if (entries.length === 0) {
    return null;
  }
  return (
    <Box sx={{ border: 1, borderColor: "divider", borderRadius: "12px" }}>
      <PagedList label={label} pager={pages.pager} variant="embedded">
        <Box component="ul" aria-label={label} sx={{ listStyle: "none", p: 0, m: 0, "& > li + li": { borderTop: 1, borderColor: "divider" } }}>
        {pages.rows.map((entry) => (
          <Stack key={entry.key} component="li" direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "space-between", px: 2, py: 1.25, minHeight: 56 }}>
            <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
              <Typography sx={{ fontWeight: 600 }}>{entry.title}</Typography>
              {entry.text && <Typography color="textSecondary">{entry.text}</Typography>}
            </Box>
            {entry.action}
          </Stack>
        ))}
        </Box>
      </PagedList>
    </Box>
  );
}
