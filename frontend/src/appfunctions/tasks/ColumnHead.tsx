import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type DragEvent } from "react";

import { errorMessage } from "../../api/errors";
import { useEditBase } from "../../shared/useEditBase";
import type { Column } from "./columns";
import { statusLabel } from "./labels";
import { useColumnChanges, useColumns } from "./useColumns";

const hint: Partial<Record<Column, string>> = {
  waiting: "Nur der Name ändert sich. Für Karten hier wird weiter gefragt, auf wen gewartet wird.",
  done: "Nur der Name ändert sich. Karten hier gelten weiter als erledigt.",
};

type Props = {
  column: Column;
  /** Of the heading. */
  id: string;
  count: number;
  /** Below the tabs, which already name the column and its number of cards. */
  narrow: boolean;
  /** Left out at the ends. */
  onLeft?: () => void;
  onRight?: () => void;
  /** Left out where the column cannot be dragged. */
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  /** Why a name was not saved, if its field is gone by then. Nothing as soon as a field is opened again. */
  onUnsaved: (error?: unknown) => void;
};

export function ColumnHead({ column, id, count, narrow, onLeft, onRight, onDragStart, onDragEnd, onUnsaved }: Props) {
  const { names, canChange } = useColumns();
  const name = names[column];
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // Undefined before the first use, so that only closing the field moves the focus.
  const [editing, setEditing] = useState<boolean>();
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editing === false) {
      opener.current?.focus();
    }
  }, [editing]);

  const edit = () => {
    onUnsaved();
    setEditing(true);
  };
  const choose = (act?: () => void) => () => {
    setAnchor(null);
    act?.();
  };

  return (
    <Stack
      direction="row"
      // Otherwise the mouse could not select text in the field.
      draggable={!!onDragStart && !editing}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      sx={{ flexShrink: 0, alignItems: "flex-start", pl: narrow ? 0.5 : 1.5, pr: canChange && !editing ? 0.5 : 1.5, py: 0.5, minHeight: 40 }}
    >
      <Typography id={id} variant="subtitle2" component="h2" sx={{ display: "flex", flexGrow: 1, minWidth: 0, justifyContent: "space-between", columnGap: 1, py: 0.625, fontWeight: 700 }}>
        {editing ? (
          <NameField column={column} onUnsaved={onUnsaved} onClose={(focused) => setEditing(focused ? false : undefined)} />
        ) : canChange && !narrow ? (
          <ButtonBase
            ref={opener}
            // Firefox starts no drag on a real button.
            component="span"
            // A Tooltip would stay open while the column is dragged.
            title="Umbenennen"
            disableRipple
            onClick={edit}
            sx={{ font: "inherit", textAlign: "start", minWidth: 0, overflowWrap: "anywhere", borderRadius: "4px", px: 0.75, mx: -0.75, "&:hover, &.Mui-focusVisible": { bgcolor: "highlight" } }}
          >
            {name}
          </ButtonBase>
        ) : (
          <Typography component="span" variant="inherit" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
            {name}
          </Typography>
        )}{" "}
        {!narrow && (
          <Typography component="span" variant="body2" color="textSecondary">
            {count}
          </Typography>
        )}
      </Typography>
      {canChange && !editing && (
        <>
          <IconButton ref={narrow ? opener : undefined} size="small" aria-label={`Spalte „${name}“ ändern`} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)}>
            <MoreHorizIcon fontSize="small" />
          </IconButton>
          <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
            <MenuItem onClick={choose(edit)}>Umbenennen</MenuItem>
            <MenuItem disabled={!onLeft} onClick={choose(onLeft)}>
              Nach links
            </MenuItem>
            <MenuItem disabled={!onRight} onClick={choose(onRight)}>
              Nach rechts
            </MenuItem>
          </Menu>
        </>
      )}
    </Stack>
  );
}

/** Tells onClose whether the focus was still in the field. */
function NameField({ column, onClose, onUnsaved }: { column: Column; onClose: (focused: boolean) => void } & Pick<Props, "onUnsaved">) {
  const { names, versions } = useColumns();
  const { rename: save, reload } = useColumnChanges();
  // The version sent has to belong to the name that was there when the field opened.
  const [base] = useState({ name: names[column], version: versions[column] });
  const [name, setName] = useState(base.name);
  const field = useRef<HTMLInputElement>(null);
  const close = () => onClose(document.activeElement === field.current);
  const { latest, onError } = useEditBase(base, async () => {
    const now = await reload();
    return { name: now.names[column], version: now.versions[column] };
  });
  const rename = useMutation({
    mutationFn: save,
    onSuccess: close,
    onError: async (error) => {
      await onError(error);
      if (!field.current) {
        onUnsaved(error);
      }
    },
  });

  const submit = () => {
    const next = name.trim() || statusLabel[column];
    if (next === (latest ?? base).name) {
      close();
    } else if (!rename.isPending) {
      rename.mutate({ column, name: next, before: latest ?? base });
    }
  };
  const conflict = latest && `Inzwischen heißt die Spalte „${latest.name}“. Enter ersetzt den Namen.`;
  const problem = rename.error ? (conflict ?? `Nicht gespeichert. ${errorMessage(rename.error)}`) : undefined;

  return (
    <TextField
      size="small"
      fullWidth
      autoFocus
      inputRef={field}
      value={name}
      placeholder={statusLabel[column]}
      onChange={(e) => setName(e.target.value)}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          submit();
        } else if (e.key === "Escape") {
          close();
        }
      }}
      onBlur={() => {
        // It stays the active element while only the window loses the focus. The name of somebody else is only replaced on purpose.
        if (document.activeElement !== field.current) {
          (latest ? close : submit)();
        }
      }}
      error={!!problem}
      helperText={problem ?? hint[column]}
      slotProps={{
        htmlInput: { "aria-label": `Name der Spalte „${base.name}“`, maxLength: 40, readOnly: rename.isPending },
        formHelperText: {
          role: problem ? "alert" : undefined,
          // Above the cards, so that they do not jump away from the pointer when the field closes.
          sx: { position: "absolute", top: "100%", zIndex: 2, m: 0, mt: 0.5, px: 1, py: 0.5, borderRadius: "4px", bgcolor: "raised", boxShadow: 2 },
        },
      }}
      sx={{ "& .MuiInputBase-root": { font: "inherit", my: "-3px", ml: "-7px" }, "& input": { height: "auto", px: "6px", py: "2px" } }}
    />
  );
}
