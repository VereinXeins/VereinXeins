import AccessTimeIcon from "@mui/icons-material/AccessTime";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import ChatBubbleOutlinedIcon from "@mui/icons-material/ChatBubbleOutlineOutlined";
import CheckBoxOutlinedIcon from "@mui/icons-material/CheckBoxOutlined";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import PriorityHighIcon from "@mui/icons-material/PriorityHigh";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";
import { useRef, useState, type ReactNode } from "react";

import type { Task, TaskPerson, TaskStatus } from "../../api/gen";
import { daysLeft } from "../../shared/calendarDay";
import { formatDate, formatShortDay } from "../../shared/format";
import { screenReaderOnly } from "../../shared/screenReaderOnly";
import { UserAvatar } from "../../shared/UserAvatar";
import { isUnassigned } from "./access";
import { cardLink } from "./cardLink";
import { LabelChips } from "./LabelChips";
import { dueLabel, inChargeLabel, isClosed, isOverdue, priorityLabel } from "./labels";
import { useColumns } from "./useColumns";

type Props = {
  task: Task;
  tenantId: string;
  /** While a move is being saved. */
  pending?: boolean;
  /** Names nobody, because only one person sees the task. */
  solo?: boolean;
  /** Left out for people who may not edit the task. */
  onMove?: (to: TaskStatus) => void;
  /** Where cards have an order of their own. up and down are left out at the ends. */
  sort?: { up?: () => void; down?: () => void };
  /** Where cards of several clubs share a board. */
  club?: string;
  /** Further badges, next to the due date. */
  badges?: ReactNode;
  /** Controls below the card, which must not open the task. */
  children?: ReactNode;
};

export function TaskCard({ task: t, tenantId, pending = false, solo = false, onMove, sort, club, badges, children }: Props) {
  const link = useRef<HTMLAnchorElement>(null);
  const closed = isClosed(t.status);
  // The avatars name the people, so only the office or what is missing has to be written out.
  const inCharge = !solo && (isUnassigned(t) ? inChargeLabel(t) : t.officeInCharge && t.office?.name);

  return (
    <Box aria-busy={pending} sx={{ px: 1.5, py: 1, opacity: pending ? 0.5 : 1 }}>
      <Box sx={{ "@media (hover: none)": { pr: onMove ? 3.5 : 0 } }}>
        {t.labels.length > 0 && (
          <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: "wrap", mb: 0.75, "& .MuiChip-root": { height: 20, border: 0, bgcolor: "highlight", fontSize: "0.75rem" } }}>
            <LabelChips labels={t.labels} max={3} />
          </Stack>
        )}
        {club && (
          <Typography variant="caption" color="textSecondary" component="div" sx={{ overflowWrap: "anywhere" }}>
            {club}
          </Typography>
        )}
        <Typography
          component={Link}
          ref={link}
          {...cardLink(tenantId, t.id)}
          // The card is dragged, not the address of the link.
          draggable={false}
          variant="body2"
          sx={{
            display: "block",
            color: "text.primary",
            textDecoration: "none",
            overflowWrap: "anywhere",
            // The whole card opens the task. The board shows the focus around it.
            "&:focus-visible": { outline: 0 },
            "&::after": { content: '""', position: "absolute", inset: 0 },
          }}
        >
          {t.title}
        </Typography>
      </Box>
      {onMove && <MoveMenu task={t} disabled={pending} onMove={onMove} sort={sort} />}
      <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.5, mt: 0.75 }}>
        {t.dueDate && <DueBadge dueDate={t.dueDate} status={t.status} />}
        {badges}
        {t.priority !== "normal" && !closed && <Badge icon={<PriorityHighIcon />}>{priorityLabel[t.priority]}</Badge>}
        {t.waitingFor && <Badge icon={<HourglassEmptyIcon />}>wartet auf {t.waitingFor}</Badge>}
        {t.stepsTotal > 0 && (
          <Badge icon={<CheckBoxOutlinedIcon />} filled={t.stepsDone === t.stepsTotal ? "navy" : undefined}>
            {t.stepsDone}/{t.stepsTotal}
            <Hidden> Schritte</Hidden>
          </Badge>
        )}
        {t.comments > 0 && (
          <Badge icon={<ChatBubbleOutlinedIcon />}>
            {t.comments}
            <Hidden> {t.comments === 1 ? "Kommentar" : "Kommentare"}</Hidden>
          </Badge>
        )}
        {inCharge && <Badge icon={t.officeInCharge ? <BadgeOutlinedIcon /> : <PersonOffOutlinedIcon />}>{inCharge}</Badge>}
        {/* Above the link for the tooltips, so a click has to be passed on. */}
        <Stack direction="row" spacing={0.5} onClick={() => link.current?.click()} sx={{ position: "relative", zIndex: 1, ml: "auto", cursor: "pointer" }}>
          {!solo && t.responsible && <Person person={t.responsible} />}
          {t.deputy && <Person person={t.deputy} deputy />}
        </Stack>
      </Stack>
      {children && <Box sx={{ position: "relative", zIndex: 1 }}>{children}</Box>}
    </Box>
  );
}

export function DueBadge({ dueDate, status, prefix }: { dueDate: string; status: TaskStatus; prefix?: string }) {
  const closed = isClosed(status);
  const days = daysLeft(dueDate);
  return (
    <Badge icon={<AccessTimeIcon />} filled={isOverdue({ dueDate, status }) ? "gold" : !closed && days === 0 ? "navy" : undefined}>
      {prefix}
      {closed || days > 1 ? (
        <span data-due>
          <span aria-hidden>{formatShortDay(dueDate, Math.abs(days) > 182)}</span>
          <Hidden>{closed ? `Frist war ${formatDate(dueDate)}` : dueLabel(dueDate)}</Hidden>
        </span>
      ) : (
        dueLabel(dueDate)
      )}
    </Badge>
  );
}

const Hidden = ({ children }: { children: ReactNode }) => (
  <Box component="span" sx={screenReaderOnly}>
    {children}
  </Box>
);

const fills = { gold: { bgcolor: "secondary.main", color: "secondary.contrastText" }, navy: { bgcolor: "primary.main", color: "primary.contrastText" } };

export function Badge({ icon, filled, children }: { icon?: ReactNode; filled?: keyof typeof fills; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", minWidth: 0, borderRadius: "4px", color: "text.secondary", "& svg": { fontSize: 16, flexShrink: 0 }, ...(filled && { px: 0.75, ...fills[filled] }) }}>
      {icon}
      <Typography component="span" sx={{ position: "relative", fontSize: "0.75rem", lineHeight: "20px", fontWeight: filled ? 600 : undefined, overflowWrap: "anywhere" }}>
        {children}
      </Typography>
    </Stack>
  );
}

function Person({ person: { displayName, hasAccess }, deputy = false }: { person: TaskPerson; deputy?: boolean }) {
  const notes = [deputy && "Vertretung", !hasAccess && "kein Zugang"].filter(Boolean).join(", ");
  const name = notes ? `${displayName} (${notes})` : displayName;
  return (
    <Tooltip title={name} describeChild>
      <Box sx={{ position: "relative" }}>
        <Box aria-hidden sx={{ opacity: hasAccess ? 1 : 0.5, "& .MuiAvatar-root": deputy ? { bgcolor: "transparent", border: "1.5px solid", borderColor: "text.secondary" } : {} }}>
          <UserAvatar name={displayName} size={24} />
        </Box>
        <Hidden>{name}</Hidden>
      </Box>
    </Tooltip>
  );
}

function MoveMenu({ task, disabled, onMove, sort }: Required<Pick<Props, "task" | "onMove">> & Pick<Props, "sort"> & { disabled: boolean }) {
  const { order, names } = useColumns();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const choose = (act?: () => void) => () => {
    setAnchor(null);
    act?.();
  };
  return (
    <>
      <IconButton
        aria-label={`„${task.title}“ verschieben`}
        aria-haspopup="menu"
        // A disabled button would lose the focus.
        aria-disabled={disabled}
        onClick={(e) => !disabled && setAnchor(e.currentTarget)}
        sx={{
          position: "absolute",
          zIndex: 1,
          top: 0,
          right: 0,
          p: 1.25,
          "@media (hover: hover)": {
            top: 4,
            right: 4,
            p: 0.5,
            bgcolor: "raised",
            opacity: anchor ? 1 : 0,
            "li:hover &, li:has(:focus-visible) &": { opacity: 1 },
            "&:hover": { bgcolor: "raised", color: "text.primary" },
          },
        }}
      >
        <MoreHorizIcon fontSize="small" />
      </IconButton>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {sort && [
          <MenuItem key="up" disabled={!sort.up} onClick={choose(sort.up)}>
            Nach oben
          </MenuItem>,
          <MenuItem key="down" disabled={!sort.down} onClick={choose(sort.down)}>
            Nach unten
          </MenuItem>,
          <Divider key="divider" />,
        ]}
        {order
          .filter((c) => c !== task.status)
          .map((c) => (
            <MenuItem key={c} onClick={choose(() => onMove(c))}>
              Verschieben nach {names[c]}
            </MenuItem>
          ))}
        <Divider />
        <MenuItem onClick={choose(() => onMove("discarded"))}>Verwerfen</MenuItem>
      </Menu>
    </>
  );
}
