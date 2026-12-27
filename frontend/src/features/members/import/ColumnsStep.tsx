import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import type { MemberImportRow } from "../../../api/gen";
import { ErrorAlert } from "../../../shared/ErrorAlert";
import { targetGroupLabel } from "../../../shared/format";
import { allFields, fieldLabel, findHeadings, toImportRows, type Field, type Mapping } from "./columns";
import type { Table } from "./readTable";

// The same limit as in the API.
const maxRows = 2000;
const maxBytes = 1_000_000;
const none = -1;

type Props = {
  table: Table;
  headingRow: number | undefined;
  onHeadingRow: (index: number | undefined) => void;
  mapping: Mapping;
  onMapping: (mapping: Mapping) => void;
  error: unknown;
  pending: boolean;
  onBack: () => void;
  onNext: (rows: MemberImportRow[]) => void;
};

export function ColumnsStep({ table, headingRow, onHeadingRow, mapping, onMapping, error, pending, onBack, onNext }: Props) {
  const headings = headingRow === undefined ? [] : (table.rows[headingRow]?.cells ?? []);
  const body = table.rows.slice(headingRow === undefined ? 0 : headingRow + 1);
  const width = body.reduce((max, r) => Math.max(max, r.cells.length), headings.length);
  const columns = Array.from({ length: width }, (_, i) => {
    const values = body.map((r) => r.cells[i] ?? "").filter((v) => v !== "");
    const name = headings[i] || `Spalte ${i + 1}`;
    return { index: i, name, empty: !headings[i] && values.length === 0, example: values.slice(0, 3).join(", ") };
  });

  const named = mapping.firstName !== undefined && mapping.lastName !== undefined;
  const rows = toImportRows(body, mapping);
  const tooMany = rows.length > maxRows;
  const tooLarge = !tooMany && new TextEncoder().encode(JSON.stringify({ dryRun: false, rows })).length > maxBytes;
  const detected = findHeadings(table.rows);
  const headingLine = table.rows[detected ?? 0]?.line;

  const choose = (field: Field, column: number) => {
    const next = Object.fromEntries(Object.entries(mapping).filter(([f, c]) => f !== field && c !== column)) as Mapping;
    onMapping(column === none ? next : { ...next, [field]: column });
  };

  return (
    <>
      <DialogContent>
        <Stack spacing={2.5}>
          <Typography>
            Passt die Zuordnung? In jedem Feld steht die Spalte aus deiner Datei, aus der die Angabe kommt.
            {table.sheet && ` Gelesen wird das Tabellenblatt „${table.sheet}“.`}
          </Typography>
          {detected === undefined && <Alert severity="info">In der Datei stehen keine bekannten Überschriften. Bitte wähle die Spalten selbst aus.</Alert>}
          <FormControlLabel
            control={<Switch checked={headingRow !== undefined} disabled={pending} onChange={(e) => onHeadingRow(e.target.checked ? (detected ?? 0) : undefined)} />}
            label={`Zeile ${headingLine} enthält Überschriften, keine Person`}
          />
          {allFields.map((field) => {
            const required = field === "firstName" || field === "lastName";
            const chosen = columns.find((c) => c.index === mapping[field]);
            return (
              <TextField
                key={field}
                select
                disabled={pending}
                required={required}
                label={fieldLabel[field]}
                value={chosen?.index ?? none}
                onChange={(e) => choose(field, Number(e.target.value))}
                helperText={chosen ? chosen.example && `Zum Beispiel: ${chosen.example}` : hint[field]}
              >
                <MenuItem value={none}>{required ? "Bitte auswählen" : "Nicht übernehmen"}</MenuItem>
                {columns
                  .filter((c) => !c.empty)
                  .map((c) => (
                    <MenuItem key={c.index} value={c.index}>
                      {c.name}
                    </MenuItem>
                  ))}
              </TextField>
            );
          })}
          {!named && (
            <Alert severity="info">Vorname und Nachname müssen in zwei getrennten Spalten stehen. Stehen sie zusammen in einer, teile sie bitte zuerst in Excel auf.</Alert>
          )}
          {named && rows.length === 0 && <Alert severity="warning">In der Datei stehen unter den Überschriften keine Mitglieder.</Alert>}
          {tooMany && (
            <Alert severity="warning">
              Die Datei hat {rows.length.toLocaleString("de-DE")} Zeilen. Auf einmal gehen höchstens {maxRows.toLocaleString("de-DE")}. Bitte teile die Liste auf mehrere Dateien auf.
            </Alert>
          )}
          {tooLarge && <Alert severity="warning">Die Liste ist zu umfangreich für einen Import. Bitte teile sie auf mehrere Dateien auf.</Alert>}
          <ErrorAlert error={error} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onBack} disabled={pending}>
          Zurück
        </Button>
        <Button variant="contained" loading={pending} disabled={!named || rows.length === 0 || tooMany || tooLarge} onClick={() => onNext(rows)}>
          Weiter
        </Button>
      </DialogActions>
    </>
  );
}

const hint: Partial<Record<Field, string>> = {
  targetGroups: `Möglich sind: ${Object.values(targetGroupLabel).join(", ")}. Ohne Zielgruppe wird niemand zu Umfragen eingeladen.`,
  guardianName: "Muss bei aktiven Jugendlichen ausgefüllt sein. E-Mail-Adresse und Telefon gehören dann dieser Person.",
};
