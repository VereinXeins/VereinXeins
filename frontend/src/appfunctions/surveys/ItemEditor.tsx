import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState, type KeyboardEvent } from "react";

import type { SurveyItem, SurveyOption, SurveyTextFormat } from "../../api/gen";
import { IconBadge } from "../../shared/IconBadge";
import { formatLabel, isBranching, itemName, itemTypeLabel, maxItems, newLabels, possibleTargets, toEnd, withoutBranching } from "./form";
import { itemTypeIcon } from "./itemTypeIcon";

const optionPresets = [
  ["Ja", "Nein"],
  ["Ja", "Nein", "Vielleicht"],
  ["Bin dabei", "Kann nicht"],
];

type Props = {
  items: SurveyItem[];
  index: number;
  onChange: (item: SurveyItem) => void;
  onMove: (by: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

export function ItemEditor({ items, index, onChange, onMove, onDuplicate, onDelete }: Props) {
  const item = items[index];
  const [branching, setBranching] = useState(item !== undefined && isBranching(item));
  if (!item) {
    return null;
  }
  const name = itemName(items, index);
  const isSection = item.type === "section";
  const perOption = item.type === "choice" && !item.multiple;
  const showBranching = branching || isBranching(item);
  const targets = possibleTargets(items, index).map((t) => ({ id: t.id, label: `${itemName(items, items.indexOf(t))}: ${t.title || "ohne Titel"}` }));

  return (
    <Card component="section" aria-label={name} sx={isSection ? { borderLeft: 4, borderColor: "secondary.main" } : undefined}>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <Stack direction="row" spacing={1.5} sx={{ flexGrow: 1, alignItems: "center" }}>
              <IconBadge size={36} solid={isSection}>
                {itemTypeIcon[item.type]}
              </IconBadge>
              <div>
                <Typography sx={{ fontWeight: 600 }} component="h3">
                  {name}
                </Typography>
                {!isSection && (
                  <Typography variant="caption" color="textSecondary">
                    {itemTypeLabel[item.type]}
                  </Typography>
                )}
              </div>
            </Stack>
            <IconButton aria-label={`${name} nach oben`} disabled={index === 0} onClick={() => onMove(-1)}>
              <ArrowUpwardIcon />
            </IconButton>
            <IconButton aria-label={`${name} nach unten`} disabled={index === items.length - 1} onClick={() => onMove(1)}>
              <ArrowDownwardIcon />
            </IconButton>
            <IconButton aria-label={`${name} kopieren`} disabled={items.length >= maxItems} onClick={onDuplicate}>
              <ContentCopyIcon />
            </IconButton>
            <IconButton aria-label={`${name} löschen`} onClick={onDelete}>
              <DeleteOutlinedIcon />
            </IconButton>
          </Stack>
          <TextField
            label={isSection ? "Titel des Abschnitts" : "Frage"}
            required
            value={item.title}
            onChange={(e) => onChange({ ...item, title: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
          <TextField
            label="Untertitel"
            multiline
            value={item.description ?? ""}
            onChange={(e) => onChange({ ...item, description: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
          />
          {item.type === "text" && (
            <TextField
              select
              label="Art der Antwort"
              value={item.format ?? "short"}
              onChange={(e) => onChange({ ...item, format: e.target.value as SurveyTextFormat })}
            >
              {Object.entries(formatLabel).map(([format, label]) => (
                <MenuItem key={format} value={format}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
          )}
          {item.type === "rating" && (
            <TextField select label="Anzahl der Sterne" value={item.levels ?? 5} onChange={(e) => onChange({ ...item, levels: Number(e.target.value) })}>
              {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <MenuItem key={n} value={n}>
                  {n}
                </MenuItem>
              ))}
            </TextField>
          )}
          {item.statements && (
            <Labels kind="Aussage" min={1} list={item.statements} onChange={(statements) => onChange({ ...item, statements })} />
          )}
          {item.type === "choice" && item.options?.every((o) => o.label.trim() === "") && (
            <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", gap: 1 }}>
              <Typography variant="body2" color="textSecondary">
                Schnell ausfüllen:
              </Typography>
              {optionPresets.map((preset) => (
                <Chip
                  key={preset.join()}
                  size="small"
                  variant="outlined"
                  color="secondary"
                  clickable
                  label={preset.join(" / ")}
                  onClick={() => onChange({ ...item, options: newLabels(...preset) })}
                />
              ))}
            </Stack>
          )}
          {item.options && (
            <Labels
              kind="Antwortoption"
              min={item.allowOther ? 1 : 2}
              list={item.options}
              onChange={(options) => onChange({ ...item, options })}
              targets={showBranching && perOption ? targets : undefined}
            />
          )}
          {showBranching && (
            <TargetSelect
              label={isSection ? "Nach diesem Abschnitt weiter mit" : perOption ? "Sonst weiter mit" : "Danach weiter mit"}
              targets={targets}
              value={item.goTo}
              onChange={(goTo) => onChange({ ...item, goTo })}
            />
          )}
          <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: 2, pt: 1, borderTop: 1, borderColor: "divider" }}>
            {!isSection && (
              <FormControlLabel
                control={<Switch checked={item.required} onChange={(e) => onChange({ ...item, required: e.target.checked })} />}
                label="Pflichtfrage"
              />
            )}
            {item.type === "choice" && (
              <>
                <FormControlLabel
                  control={
                    <Switch
                      checked={item.multiple ?? false}
                      onChange={(e) =>
                        onChange({ ...item, multiple: e.target.checked, options: item.options?.map((o) => ({ ...o, goTo: undefined })) })
                      }
                    />
                  }
                  label="Mehrere Antworten"
                />
                <FormControlLabel
                  control={
                    <Switch
                      checked={item.allowOther ?? false}
                      disabled={item.allowOther && (item.options?.length ?? 0) < 2}
                      onChange={(e) => onChange({ ...item, allowOther: e.target.checked })}
                    />
                  }
                  label="„Sonstiges“ mit Freitext"
                />
              </>
            )}
            <FormControlLabel
              control={
                <Switch
                  checked={showBranching}
                  onChange={(e) => {
                    setBranching(e.target.checked);
                    if (!e.target.checked) {
                      onChange(withoutBranching(item));
                    }
                  }}
                />
              }
              label="Verzweigung"
            />
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

type Target = { id: string; label: string };
type LabelsProps = { kind: string; min: number; list: SurveyOption[]; onChange: (list: SurveyOption[]) => void; targets?: Target[] };

const maxLabels = 50;

function Labels({ kind, min, list, onChange, targets }: LabelsProps) {
  const add = () => onChange([...list, ...newLabels("")]);
  const addOnEnter = (e: KeyboardEvent, i: number) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) {
      return;
    }
    e.preventDefault();
    if (i === list.length - 1 && list[i]?.label.trim() && list.length < maxLabels) {
      add();
    }
  };
  return (
    <>
      {list.map((entry, i) => (
        <Stack key={entry.id} direction="row" sx={{ alignItems: "center", gap: 1 }}>
          <Stack direction={{ xs: "column", sm: "row" }} sx={{ gap: 1, flexGrow: 1 }}>
            <TextField
              label={`${kind} ${i + 1}`}
              required
              size="small"
              fullWidth
              autoFocus={i >= min && entry.label === ""}
              value={entry.label}
              onChange={(e) => onChange(list.with(i, { ...entry, label: e.target.value }))}
              onKeyDown={(e) => addOnEnter(e, i)}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
            {targets && (
              <TargetSelect
                label={`Bei ${kind} ${i + 1} weiter mit`}
                targets={targets}
                value={entry.goTo}
                onChange={(goTo) => onChange(list.with(i, { ...entry, goTo }))}
              />
            )}
          </Stack>
          <IconButton aria-label={`${kind} ${i + 1} entfernen`} disabled={list.length <= min} onClick={() => onChange(list.toSpliced(i, 1))}>
            <DeleteOutlinedIcon />
          </IconButton>
        </Stack>
      ))}
      <Button
        startIcon={<AddIcon />}
        disabled={list.length >= maxLabels}
        onClick={add}
        sx={{ alignSelf: "flex-start" }}
      >
        {kind} hinzufügen
      </Button>
    </>
  );
}

type TargetSelectProps = { label: string; targets: Target[]; value?: string; onChange: (goTo: string | undefined) => void };

function TargetSelect({ label, targets, value, onChange }: TargetSelectProps) {
  return (
    <TextField
      select
      size="small"
      fullWidth
      label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || undefined)}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
    >
      <MenuItem value="">der Reihe nach</MenuItem>
      {targets.map((t) => (
        <MenuItem key={t.id} value={t.id}>
          {t.label}
        </MenuItem>
      ))}
      <MenuItem value={toEnd}>Ende der Umfrage</MenuItem>
    </TextField>
  );
}
