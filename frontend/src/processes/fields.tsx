import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import FormHelperText from "@mui/material/FormHelperText";
import FormLabel from "@mui/material/FormLabel";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import type { Channel, ProcessField, ProcessValues } from "../api/gen";
import { channelInfo } from "../features/channels/channels";
import { formatValue, list, parseNumber, text, type FieldForm } from "./fieldValues";

type InputsProps = { fields: ProcessField[]; form: FieldForm; onChange: (form: FieldForm) => void; channels: Channel[] };

export function FieldInputs({ fields, form, onChange, channels }: InputsProps) {
  return (
    <>
      {fields.map((field) => {
        const { key, label, help, kind, required, options = [] } = field;
        const set = (value: string | string[]) => onChange({ ...form, [key]: value });
        const typed = text(form[key]);
        if (kind === "channels") {
          return <ChannelInput key={key} field={field} chosen={list(form[key])} channels={channels} onChange={set} />;
        }
        if (kind === "choice" || kind === "yes_no") {
          const choices = kind === "choice" ? options : [{ key: "yes", label: "Ja" }, { key: "no", label: "Nein" }];
          return (
            <TextField key={key} select label={label} required={required} helperText={help} value={typed} onChange={(e) => set(e.target.value)}>
              {!required && <MenuItem value="">Keine Angabe</MenuItem>}
              {choices.map((o) => (
                <MenuItem key={o.key} value={o.key}>
                  {o.label}
                </MenuItem>
              ))}
            </TextField>
          );
        }
        if (kind === "date") {
          return <TextField key={key} type="date" label={label} required={required} helperText={help} value={typed} onChange={(e) => set(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />;
        }
        if (kind === "number") {
          const unreadable = !!typed.trim() && parseNumber(typed) === undefined;
          return (
            <TextField
              key={key}
              label={label}
              required={required}
              error={unreadable}
              helperText={unreadable ? "Bitte eine Zahl eingeben, zum Beispiel 12 oder 12,5." : help}
              value={typed}
              onChange={(e) => set(e.target.value)}
              slotProps={{ htmlInput: { inputMode: "decimal" } }}
            />
          );
        }
        return <TextField key={key} multiline minRows={2} label={label} required={required} helperText={help} value={typed} onChange={(e) => set(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />;
      })}
    </>
  );
}

function ChannelInput({ field: { label, help, required }, chosen, channels, onChange }: { field: ProcessField; chosen: Channel[]; channels: Channel[]; onChange: (chosen: Channel[]) => void }) {
  return (
    <FormControl component="fieldset" required={required}>
      <FormLabel component="legend">{label}</FormLabel>
      <FormGroup>
        {channels.map((channel) => (
          <FormControlLabel
            key={channel}
            label={channelInfo[channel].name}
            control={<Checkbox name={channel} checked={chosen.includes(channel)} onChange={(_, checked) => onChange(checked ? [...chosen, channel] : chosen.filter((c) => c !== channel))} />}
          />
        ))}
      </FormGroup>
      <FormHelperText>{channels.length === 0 ? "Kein Kanal verfügbar. Admins schalten unter „Kanäle“ ein, was ihr nutzt." : help}</FormHelperText>
    </FormControl>
  );
}

// Without showEmpty, fields nobody answered are left out.
export function ValueList({ fields, values, showEmpty = false }: { fields: ProcessField[]; values: ProcessValues; showEmpty?: boolean }) {
  const rows = fields.map((field) => ({ field, value: formatValue(field, values[field.key]) })).filter(({ value }) => showEmpty || value !== undefined);
  if (rows.length === 0) {
    return null;
  }
  return (
    <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 2fr) minmax(0, 3fr)" }, columnGap: 2, rowGap: { xs: 0, sm: 0.5 } }}>
      {rows.map(({ field, value }) => (
        <Box key={field.key} sx={{ display: "contents" }}>
          <Typography component="dt" variant="body2" color="textSecondary" sx={{ overflowWrap: "anywhere", mt: { xs: 0.75, sm: 0 } }}>
            {field.label}
          </Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: "anywhere", whiteSpace: "pre-line" }}>
            {value ?? "–"}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}
