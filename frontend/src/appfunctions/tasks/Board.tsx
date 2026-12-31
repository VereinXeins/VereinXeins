import Box from "@mui/material/Box";
import Snackbar from "@mui/material/Snackbar";
import type { Theme } from "@mui/material/styles";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useMutation } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";

import { errorMessage, hasErrorCode } from "../../api/errors";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { screenReaderOnly } from "../../shared/screenReaderOnly";
import { ColumnHead } from "./ColumnHead";
import type { Column } from "./columns";
import { useColumnChanges, useColumns } from "./useColumns";

/** The board brings the surface of the card. Without onMove it cannot be dragged. after is the card above on a sortable board, none on top. */
export type BoardItem = { key: string; title: string; column: Column; card: ReactNode; onMove?: (to: Column, after?: string) => void; /** While a move is being saved. */ pending?: boolean };

type Landing<T> = { column: Column; after?: T };

type Props = {
  items: BoardItem[];
  /** The one shown in narrow windows, where the others are behind tabs. */
  column: Column;
  onColumn: (column: Column) => void;
  /** Stays in view below the cards of a column. */
  quickAdd?: (column: Column) => ReactNode;
  /** Cards can be put anywhere in a column. Otherwise they are only taken into one, whose order is given. */
  sortable?: boolean;
};

export function Board({ items, column: shown, onColumn, quickAdd, sortable = false }: Props) {
  const narrow = useMediaQuery((t: Theme) => t.breakpoints.down("md"));
  const id = useId();
  const [dragged, setDragged] = useState<{ key: string; column: Column; height: number }>();
  const [over, setOver] = useState<Landing<string>>();
  const draggedItem = items.find((i) => i.key === dragged?.key && i.column === dragged.column);

  const { order: savedOrder, names, canChange } = useColumns();
  const { arrange, reload } = useColumnChanges();
  const arranging = useMutation({
    mutationFn: ({ order }: { column: Column; order: Column[] }) => arrange(order),
    onError: async (error) => {
      if (hasErrorCode(error, "outdated")) {
        await reload().catch(() => {});
      }
    },
  });
  // A name that could not be saved after its field was gone, for example behind another tab.
  const [unsaved, setUnsaved] = useState<{ column: Column; error: unknown }>();
  // The new order while it is being saved.
  const [arranged, setArranged] = useState<Column[]>();
  const order = arranged ?? savedOrder;
  const [lifted, setLifted] = useState<{ column: Column; height: number }>();
  const [beside, setBeside] = useState<Landing<Column>>();

  // Changes of the order can be seen, so they are only said to screen readers.
  const [notice, setNotice] = useState({ text: "", open: false, quiet: false });
  const elements = useRef(new Map<string, HTMLElement>());
  const placesBefore = useRef(new Map<string, { column: Column; place: number; pending?: boolean }>());
  const lastFocused = useRef<string>(undefined);

  useEffect(() => {
    const before = placesBefore.current;
    const total = { idea: 0, open: 0, in_progress: 0, waiting: 0, done: 0 };
    const places = new Map(items.map((i) => [i.key, { column: i.column, place: ++total[i.column], pending: i.pending }]));
    placesBefore.current = places;

    const moved = items.filter((i) => before.has(i.key) && before.get(i.key)?.column !== i.column);
    // Not what others have sorted.
    const sorted = items.find((i) => before.get(i.key)?.pending && before.get(i.key)?.column === i.column && before.get(i.key)?.place !== places.get(i.key)?.place);
    if (moved.length > 0) {
      setNotice({ text: moved.map((i) => `„${i.title}“ ist jetzt in „${names[i.column]}“.`).join(" "), open: true, quiet: false });
    } else if (sorted) {
      setNotice({ text: `„${sorted.title}“ ist jetzt an Stelle ${places.get(sorted.key)?.place} von ${total[sorted.column]} in „${names[sorted.column]}“.`, open: true, quiet: true });
      elements.current.get(sorted.key)?.scrollIntoView({ block: "nearest" });
    }

    // A moved card is a new element, so the focus would start over at the top of the page.
    const key = lastFocused.current ?? "";
    const from = before.get(key)?.column;
    if (from && from !== places.get(key)?.column && document.activeElement === document.body) {
      (elements.current.get(key)?.querySelector<HTMLElement>("[aria-haspopup=menu]") ?? document.getElementById(`${id}-${from}`))?.focus();
    }

    const added = items.find((i) => before.size > 0 && !before.has(i.key));
    const element = added && elements.current.get(added.key);
    if (element?.closest("section")?.contains(document.activeElement)) {
      element.scrollIntoView({ block: "nearest" });
    }
  }, [id, items, names]);

  const count = (c: Column) => items.filter((i) => i.column === c).length;

  const endDrag = () => {
    setDragged(undefined);
    setOver(undefined);
    setLifted(undefined);
    setBeside(undefined);
  };
  // The browser reports no end of dragging for an element that is gone.
  if (dragged && !draggedItem) {
    endDrag();
  }
  // Both give nothing where the dragged card or column already is.
  const cardLanding = (c: Column, { currentTarget, clientY }: DragEvent): Landing<string> | undefined => {
    if (!sortable) {
      return { column: c };
    }
    const inColumn = items.filter((i) => i.column === c && !i.pending);
    const after = lastPassed(currentTarget, "li", dragged?.key, (box) => box.top + box.height / 2 < clientY);
    return draggedItem?.column === c && inColumn[inColumn.indexOf(draggedItem) - 1]?.key === after ? undefined : { column: c, after };
  };
  const columnLanding = (column: Column, { currentTarget, clientX }: DragEvent): Landing<Column> | undefined => {
    const after = lastPassed(currentTarget, "section", column, (box) => box.left + box.width / 2 < clientX) as Column | undefined;
    return order[order.indexOf(column) - 1] === after ? undefined : { column, after };
  };
  const putColumn = ({ column, after }: Landing<Column>) => {
    const others = order.filter((c) => c !== column);
    const next = others.toSpliced(after ? others.indexOf(after) + 1 : 0, 0, column);
    setArranged(next);
    arranging.mutate(
      { column, order: next },
      {
        onSettled: () => setArranged(undefined),
        onSuccess: () => {
          setNotice({ text: `Die Spalte „${names[column]}“ ist jetzt an Stelle ${next.indexOf(column) + 1} von ${next.length}.`, open: true, quiet: true });
          document.getElementById(`${id}-${column}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
        },
      },
    );
  };

  const dropZone = <T,>(landing: Landing<T> | undefined, find: (e: DragEvent) => Landing<T> | undefined, set: (to?: Landing<T>) => void, drop: (to: Landing<T>) => void) => ({
    // Otherwise the browser refuses a drop right after the element below the pointer has changed.
    onDragEnter: (e: DragEvent) => e.preventDefault(),
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      const to = find(e);
      if (to?.column !== landing?.column || to?.after !== landing?.after) {
        set(to);
      }
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        set(undefined);
      }
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      endDrag();
      if (landing) {
        drop(landing);
      }
    },
  });
  // Cards only land in columns and columns only between columns.
  const cardZone = (c: Column) =>
    draggedItem?.onMove && (sortable || draggedItem.column !== c) ? dropZone(over, (e) => cardLanding(c, e), setOver, (to) => draggedItem.onMove?.(to.column, to.after)) : undefined;
  const columnZone = lifted && dropZone(beside, (e) => columnLanding(lifted.column, e), setBeside, putColumn);

  const surface = (item: BoardItem) => (
    <Box
      key={item.key}
      component="li"
      // A card that is just leaving is no neighbour to put another one below.
      data-key={item.pending ? undefined : item.key}
      ref={(element: HTMLElement | null) => {
        if (element) {
          elements.current.set(item.key, element);
        }
        return () => void elements.current.delete(item.key);
      }}
      draggable={!narrow && !!item.onMove}
      onDragStart={(e: DragEvent<HTMLElement>) => {
        if (!isItself(e)) {
          return;
        }
        e.dataTransfer.setData("text/plain", item.title);
        e.dataTransfer.effectAllowed = "move";
        showTilted(e, e.currentTarget);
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
    const cards = items.filter((i) => i.column === c);
    const gap = sortable && over?.column === c && <Box key="landing" component="li" aria-hidden sx={{ height: dragged?.height, borderRadius: "8px", bgcolor: "highlight" }} />;
    const at = order.indexOf(c);
    const next = order[at + 1];
    const canPut = canChange && !arranged;
    const head = (
      <ColumnHead
        column={c}
        id={`${id}-title-${c}`}
        count={cards.length}
        narrow={narrow}
        onLeft={canPut && at > 0 ? () => putColumn({ column: c, after: order[at - 2] }) : undefined}
        onRight={canPut && next ? () => putColumn({ column: c, after: next }) : undefined}
        onDragStart={
          canPut && !narrow
            ? (e) => {
                if (!isItself(e)) {
                  return;
                }
                const column = e.currentTarget.parentElement!;
                e.dataTransfer.setData("text/plain", names[c]);
                e.dataTransfer.effectAllowed = "move";
                showTilted(e, column);
                setLifted({ column: c, height: column.offsetHeight });
              }
            : undefined
        }
        onDragEnd={endDrag}
        onUnsaved={(error) => setUnsaved(error ? { column: c, error } : undefined)}
      />
    );
    return (
      <Box
        key={c}
        data-key={c}
        component="section"
        {...cardZone(c)}
        sx={{ flex: narrow ? "1 1 auto" : "0 0 272px", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", opacity: lifted?.column === c ? 0.4 : 1 }}
      >
        <Box
          sx={(t) => ({
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            borderRadius: "12px",
            bgcolor: "background.default",
            ...(!sortable && over?.column === c && { outline: "2px solid", outlineColor: "secondary.main" }),
            "&[data-lifted]": { transform: "rotate(2deg)", boxShadow: `0 8px 20px color-mix(in srgb, ${t.vars!.palette.board} 45%, transparent)` },
          })}
        >
          {!narrow && head}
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
            {narrow && canChange && head}
            {narrow && cards.length === 0 && (
              <Typography variant="body2" color="textSecondary" sx={{ p: 0.5 }}>
                Hier ist gerade nichts.
              </Typography>
            )}
            <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1 }}>
              {cards.map(surface).toSpliced(cards.findIndex((i) => i.key === over?.after) + 1, 0, <Fragment key="gap">{gap}</Fragment>)}
            </Box>
          </Box>
          {quickAdd?.(c)}
        </Box>
      </Box>
    );
  };
  const columnGap = beside && <Box key="landing" aria-hidden sx={(t) => ({ flex: "0 0 272px", height: lifted?.height, borderRadius: "12px", bgcolor: `color-mix(in srgb, ${t.vars!.palette.common.white} 18%, transparent)` })} />;

  // Only the title is cut in a narrow window, never where the card went.
  const target = notice.text.lastIndexOf(" ist jetzt in ");

  const problem = (what: string, { column }: { column: Column }, error: unknown) => ({
    code: "not_saved",
    message: `Die Spalte „${names[column]}“ wurde nicht ${what}. ${hasErrorCode(error, "outdated") ? "Jemand anderes hat die Spalten inzwischen geändert." : errorMessage(error)}`,
  });

  return (
    <>
      <ErrorAlert error={arranging.error && problem("verschoben", arranging.variables, arranging.error)} />
      <ErrorAlert error={unsaved && problem("umbenannt", unsaved, unsaved.error)} />
      <Box sx={{ display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 240, borderRadius: "14px", bgcolor: "board" }}>
        {/* Always there, so that screen readers notice the message. At the top it leaves "Aufgabe hinzufügen" free, and clicks go through it. */}
        <Box role="status">
          {notice.quiet ? (
            <Box sx={screenReaderOnly}>{notice.text}</Box>
          ) : (
            <Snackbar
              key={notice.text}
              open={notice.open}
              message={
                <>
                  <span>{notice.text.slice(0, target)}</span>
                  {notice.text.slice(target)}
                </>
              }
              autoHideDuration={3000}
              onClose={() => setNotice((n) => ({ ...n, open: false }))}
              anchorOrigin={{ vertical: "top", horizontal: "center" }}
              slotProps={{ content: { role: "presentation" } }}
              sx={{
                pointerEvents: "none",
                // On a phone it would cover the bar of an open card.
                zIndex: (t) => t.zIndex.modal - 1,
                top: { xs: 8, md: 16 },
                left: { sm: "calc(50% + var(--nav-width) / 2)" },
                "& .MuiSnackbarContent-root": { flexWrap: "nowrap", minWidth: 0 },
                "& .MuiSnackbarContent-message": { display: "flex", overflow: "hidden", whiteSpace: "pre" },
                "& span": { overflow: "hidden", textOverflow: "ellipsis" },
              }}
            />
          )}
        </Box>
        {narrow && (
          <Tabs
            data-color-scheme="dark"
            value={shown}
            onChange={(_, c: Column) => onColumn(c)}
            variant="fullWidth"
            textColor="inherit"
            indicatorColor="secondary"
            aria-label="Spalten"
            sx={{ flexShrink: 0, color: "text.primary" }}
          >
            {order.map((c) => (
              <Tab
                key={c}
                id={`${id}-${c}`}
                value={c}
                aria-label={`${names[c]} ${count(c)}`}
                aria-controls={c === shown ? `${id}-panel` : undefined}
                icon={<strong>{count(c)}</strong>}
                label={
                  <Box component="span" sx={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden", overflowWrap: "anywhere", hyphens: "auto" }}>
                    {names[c]}
                  </Box>
                }
                sx={{ minWidth: 0, px: 0.25, justifyContent: "flex-start", fontSize: "0.8125rem" }}
              />
            ))}
          </Tabs>
        )}
        <Box {...columnZone} onDragOverCapture={scrollAtEdge} sx={{ display: "flex", gap: 1.5, flexGrow: 1, minHeight: 0, p: narrow ? 1 : 1.5, overflowX: "auto" }}>
          {narrow ? list(shown) : order.map(list).toSpliced(beside?.after ? order.indexOf(beside.after) + 1 : 0, 0, <Fragment key="gap">{columnGap}</Fragment>)}
        </Box>
      </Box>
    </>
  );
}

/** Text that is selected inside can be dragged as well, and its events come by here. */
const isItself = (e: DragEvent) => e.target === e.currentTarget;

/** The key of the last card or column, apart from the dragged one, whose middle the pointer has passed. */
const lastPassed = (within: Element, tag: "li" | "section", dragged: string | undefined, isPassed: (box: DOMRect) => boolean) =>
  [...within.querySelectorAll<HTMLElement>(`${tag}[data-key]`)].findLast((e) => e.dataset.key !== dragged && isPassed(e.getBoundingClientRect()))?.dataset.key;

// The browser itself only scrolls the list below the pointer, not the board around it.
function scrollAtEdge({ currentTarget: board, clientX }: DragEvent) {
  const { left, right } = board.getBoundingClientRect();
  board.scrollLeft += clientX > right - 48 ? 16 : clientX < left + 48 ? -16 : 0;
}

// The browser drags a picture of the element, which cannot be styled directly.
function showTilted({ clientX, clientY, dataTransfer }: DragEvent, element: HTMLElement) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const margin = 32;
  const picture = document.createElement("div");
  picture.setAttribute("aria-hidden", "true");
  picture.style.cssText = `position: fixed; top: -9999px; left: 0; width: ${width + 2 * margin}px; padding: ${margin}px; list-style: none`;
  const copy = element.cloneNode(true) as HTMLElement;
  copy.style.height = `${height}px`;
  copy.dataset.lifted = "";
  picture.append(copy);
  document.body.append(picture);
  dataTransfer.setDragImage(picture, clientX - left + margin, clientY - top + margin);
  setTimeout(() => picture.remove());
}
