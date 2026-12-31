import TextField, { type TextFieldProps } from "@mui/material/TextField";

type Props = TextFieldProps & { incomplete?: boolean; readOnly?: boolean };

/** A half-typed date has no value, as if there were none. Whoever saves has to look at the validity of the input and say with incomplete that it is not saved. */
export function DueInput({ incomplete = false, readOnly, helperText, ...props }: Props) {
  return (
    <TextField
      fullWidth
      type="date"
      label="Frist"
      error={incomplete}
      helperText={incomplete ? "Bitte Tag, Monat und das Jahr mit vier Stellen angeben." : helperText}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: "2000-01-01", max: "9999-12-31", readOnly } }}
      {...props}
    />
  );
}
