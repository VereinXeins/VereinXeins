import Box from "@mui/material/Box";
import Snackbar from "@mui/material/Snackbar";
import type { Theme } from "@mui/material/styles";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";

import { columns, type Column } from "./columns";
import { statusLabel } from "./labels";

/** The board brings the surface of the card. Without onMove it cannot be dragged. */
export type BoardItem = { key: string; title: string; column: Column; card: ReactNode; onMove?: (to: Column) => void };

type Props = {
  items: BoardItem[];
  /** The one shown in narrow windows, where the others are behind tabs. */
  column: Column;
  onColumn: (column: Column) => void;
  /** Stays in view below the cards of a column. */
  quickAdd?: (column: Column) => ReactNode;
};

export function Board({ items, column: shown, onColumn, quickAdd }: Props) {
  const narrow = useMediaQuery((t: Theme) => t.breakpoints.down("md"));
  const id = useId();
  const [dragged, setDragged] = useState<{ key: string; column: Column; height: number }>();
  const [over, setOver] = useState<Column>();
  const draggedItem = items.find((i) => i.key === dragged?.key && i.column === dragged.column);

  const [notice, setNotice] = useState({ text: "", open: false });
  const elements = useRef(new Map<string, HTMLElement>());
  const columnsBefore = useRef(new Map<string, Column>());
  const lastFocused = useRef<string>(undefined);

  useEffect(() => {
    const before = columnsBefore.current;
    columnsBefore.current = new Map(items.map((i) => [i.key, i.column]));

    const moved = items.filter((i) => before.has(i.key) && before.get(i.key) !== i.column);
    if (moved.length > 0) {
      setNotice({ text: moved.map((i) => `„${i.title}“ ist jetzt in „${statusLabel[i.column]}“.`).join(" "), open: true });
    }

    // A moved card is a new element, so the focus would start over at the top of the page.
    const key = lastFocused.current ?? "";
    const from = before.get(key);
    if (from && from !== columnsBefore.current.get(key) && document.activeElement === document.body) {
      (elements.current.get(key)?.querySelector<HTMLElement>("[aria-haspopup=menu]") ?? document.getElementById(`${id}-${from}`))?.focus();
    }

    const added = items.find((i) => before.size > 0 && !before.has(i.key));
    const element = added && elements.current.get(added.key);
    if (element?.closest("section")?.contains(document.activeElement)) {
      element.scrollIntoView({ block: "nearest" });
    }
  }, [id, items]);

  const count = (c: Column) => items.filter((i) => i.column === c).length;

  const endDrag = () => {
    setDragged(undefined);
    setOver(undefined);
  };
  // The browser reports no end of dragging for an element that is gone.
  if (dragged && !draggedItem) {
    endDrag();
  }
  const dropZone = (c: Column) => {
    const onMove = draggedItem?.column === c ? undefined : draggedItem?.onMove;
    return (
      onMove && {
        onDragOver: (e: DragEvent) => {
          e.preventDefault();
          setOver(c);
        },
        onDragLeave: (e: DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setOver(undefined);
          }
        },
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          endDrag();
          onMove(c);
        },
      }
    );
  };

  const surface = (item: BoardItem) => (
    <Box
      key={item.key}
      component="li"
      ref={(element: HTMLElement | null) => {
        if (element) {
          elements.current.set(item.key, element);
        }
        return () => void elements.current.delete(item.key);
      }}
      draggable={!narrow && !!item.onMove}
      onDragStart={(e: DragEvent<HTMLElement>) => {
        e.dataTransfer.setData("text/plain", item.title);
        e.dataTransfer.effectAllowed = "move";
        showTilted(e);
        setDragged({ key: item.key, column: item.column, height: e.currentTarget.offsetHeight });
      }}
      onDragEnd={endDrag}
      onFocus={() => (lastFocused.current = item.key)}
      onBlur={(e) => {
        // It stays the active element while only the window loses the focus.
        if (!e.currentTarget.contains(document.activeElement)) {
          lastFocused.current = undefined;
        }
      }}
      sx={(t) => ({
        position: "relative",
        minWidth: 0,
        borderRadius: "8px",
        bgcolor: "raised",
        boxShadow: `0 1px 2px color-mix(in srgb, ${t.vars!.palette.board} 25%, transparent)`,
        ...(item === draggedItem
          ? { opacity: 0.4, "& [aria-haspopup=menu]": { visibility: "hidden" } }
          : {
              opacity: 1,
              "&:hover": { outline: "2px solid", outlineColor: "secondary.main" },
              "&:has(:focus-visible)": { outline: "2px solid", outlineColor: "text.primary" },
            }),
        "&[data-lifted]": { opacity: 1, transform: "rotate(4deg)", boxShadow: `0 8px 20px color-mix(in srgb, ${t.vars!.palette.board} 45%, transparent)` },
      })}
    >
      {item.card}
    </Box>
  );

  const list = (c: Column) => {
    // While dragging, a gap shows where the order of the cards will put the dragged one.
    const cards = items.filter((i) => i.column === c || (over === c && i === draggedItem));
    return (
      <Box key={c} component="section" {...dropZone(c)} sx={{ flex: narrow ? "1 1 auto" : "0 0 272px", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            borderRadius: "12px",
            bgcolor: "background.default",
            ...(over === c && { outline: "2px solid", outlineColor: "secondary.main" }),
          }}
        >
          {!narrow && (
            <Typography id={`${id}-title-${c}`} variant="subtitle2" component="h2" sx={{ display: "flex", justifyContent: "space-between", px: 1.5, py: 1.25, fontWeight: 700 }}>
              {statusLabel[c]}{" "}
              <Typography component="span" variant="body2" color="textSecondary">
                {count(c)}
              </Typography>
            </Typography>
          )}
          <Box
            id={narrow ? `${id}-panel` : `${id}-${c}`}
            role={narrow ? "tabpanel" : "region"}
            aria-labelledby={narrow ? `${id}-${c}` : `${id}-title-${c}`}
            tabIndex={0}
            data-scroll-restoration-id={`board-${c}`}
            sx={{
              minHeight: 8,
              overflow: "auto",
              scrollPaddingBlock: "8px",
              // Lets hidden labels scroll along instead of stretching the page.
              position: "relative",
              p: 1,
              pt: narrow ? 1 : 0.25,
              borderRadius: "12px",
              "&:focus-visible": { outline: "2px solid", outlineColor: "text.primary", outlineOffset: -2 },
            }}
          >
            {narrow && cards.length === 0 && (
              <Typography variant="body2" color="textSecondary" sx={{ p: 0.5 }}>
                Hier ist gerade nichts.
              </Typography>
            )}
            <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1 }}>
              {cards.map((item) =>
                item.column === c ? surface(item) : <Box key="landing" component="li" aria-hidden sx={{ height: dragged?.height, borderRadius: "8px", bgcolor: "highlight" }} />,
              )}
            </Box>
          </Box>
          {quickAdd?.(c)}
        </Box>
      </Box>
    );
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 240, borderRadius: "14px", bgcolor: "board" }}>
      {/* Always there, so that screen readers notice the message. At the top it leaves "Aufgabe hinzufügen" free, and clicks go through it. */}
      <Box role="status">
        <Snackbar
          key={notice.text}
          open={notice.open}
          message={notice.text}
          autoHideDuration={6000}
          onClose={() => setNotice((n) => ({ ...n, open: false }))}
          anchorOrigin={{ vertical: "top", horizontal: "center" }}
          slotProps={{ content: { role: "presentation" } }}
          sx={{ pointerEvents: "none", top: { xs: 8, md: 16 }, left: { sm: "calc(50% + var(--nav-width) / 2)" } }}
        />
      </Box>
      {narrow && (
        <Tabs
          data-color-scheme="dark"
          value={shown}
          onChange={(_, c: Column) => onColumn(c)}
          variant="fullWidth"
          textColor="inherit"
          indicatorColor="secondary"
          aria-label="Listen"
          sx={{ flexShrink: 0, color: "text.primary" }}
        >
          {columns.map((c) => (
            <Tab
              key={c}
              id={`${id}-${c}`}
              value={c}
              aria-label={`${statusLabel[c]} ${count(c)}`}
              aria-controls={c === shown ? `${id}-panel` : undefined}
              icon={<strong>{count(c)}</strong>}
              label={statusLabel[c]}
              sx={{ minWidth: 0, px: 0.25, justifyContent: "flex-start", fontSize: "0.8125rem" }}
            />
          ))}
        </Tabs>
      )}
      <Box sx={{ display: "flex", gap: 1.5, flexGrow: 1, minHeight: 0, p: narrow ? 1 : 1.5, overflowX: "auto" }}>{narrow ? list(shown) : columns.map(list)}</Box>
    </Box>
  );
}

// The browser drags a picture of the element, which cannot be styled directly.
function showTilted({ currentTarget: card, clientX, clientY, dataTransfer }: DragEvent<HTMLElement>) {
  const { left, top, width } = card.getBoundingClientRect();
  const margin = 32;
  const picture = document.createElement("div");
  picture.setAttribute("aria-hidden", "true");
  picture.style.cssText = `position: fixed; top: -9999px; left: 0; width: ${width + 2 * margin}px; padding: ${margin}px; list-style: none`;
  const copy = card.cloneNode(true) as HTMLElement;
  copy.dataset.lifted = "";
  picture.append(copy);
  document.body.append(picture);
  dataTransfer.setDragImage(picture, clientX - left + margin, clientY - top + margin);
  setTimeout(() => picture.remove());
}
