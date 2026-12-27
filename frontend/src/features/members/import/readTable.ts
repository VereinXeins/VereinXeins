import { guessMapping } from "./columns";

export type Row = { line: number; cells: string[] };
export type Table = { sheet?: string; rows: Row[] };

// The message is shown to the user as it is.
export class FileError extends Error {}

const maxBytes = 5 * 1024 * 1024;

export async function readTable(file: File): Promise<Table> {
  if (file.size > maxBytes) {
    throw new FileError("Die Datei ist zu groß. Eine reine Mitgliederliste ist kleiner als 5 MB.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const table = isZip(bytes) ? await readExcel(bytes) : isOldOffice(bytes) ? oldExcel() : await readCsv(bytes);
  if (table.rows.length === 0) {
    throw new FileError("In der Datei steht nichts.");
  }
  return table;
}

const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((b, i) => bytes[i] === b);
const isZip = (bytes: Uint8Array) => startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
const isOldOffice = (bytes: Uint8Array) => startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]);

function oldExcel(): never {
  throw new FileError("Diese Datei ist im alten Excel-Format (.xls) oder mit einem Passwort geschützt. Bitte öffne sie in Excel und speichere sie ohne Passwort als „Excel-Arbeitsmappe (.xlsx)“.");
}

async function readExcel(bytes: Uint8Array): Promise<Table> {
  // Every other entry point starts workers from blob: URLs, which our Content-Security-Policy forbids.
  const { default: readSheets } = await import("read-excel-file/universal-single-thread");
  let sheets;
  try {
    sheets = await readSheets(bytes);
  } catch {
    throw new FileError("Diese Datei lässt sich nicht lesen. Bitte öffne sie in Excel und speichere sie als „Excel-Arbeitsmappe (.xlsx)“.");
  }
  const filled = sheets.map(({ sheet, data }) => ({ sheet, rows: toRows(data) })).filter(({ rows }) => rows.length > 0);
  const first = filled[0];
  return { rows: first?.rows ?? [], sheet: filled.length > 1 ? first?.sheet : undefined };
}

async function readCsv(bytes: Uint8Array): Promise<Table> {
  // With mixed line endings the library would join lines without reporting an error.
  const text = decode(bytes).replace(/\r\n?/g, "\n");
  if (text.includes("\0")) {
    throw new FileError("Diese Datei ist keine Tabelle. Bitte wähle eine Excel-Datei (.xlsx) oder eine CSV-Datei.");
  }
  const { default: Papa } = await import("papaparse");
  // Excel reads this line as an instruction, not as content. It still counts as a line.
  const declared = /^sep=([;,\t])\n/i.exec(text)?.[1];
  // The library guesses wrong as soon as a title or an empty line stands above the list.
  const tables = (declared ? [declared] : [";", ",", "\t"]).map((delimiter) => {
    const { data, errors } = Papa.parse<string[]>(text, { delimiter });
    return { rows: toRows(data).slice(declared ? 1 : 0), errors };
  });
  const best = tables.reduce((a, b) => (fit(b.rows) > fit(a.rows) ? b : a));
  const broken = best.errors.find((e) => e.type === "Quotes");
  if (broken) {
    // An unclosed quote would swallow the following lines into one cell.
    throw new FileError(`In Zeile ${(broken.row ?? 0) + 1} der Datei ist ein Anführungszeichen (") falsch gesetzt. Bitte verbessere die Zeile, oder speichere die Liste in Excel als „Excel-Arbeitsmappe (.xlsx)“.`);
  }
  return { rows: best.rows };
}

// Recognized headings count more than the number of cells, because cells may contain the other separators.
function fit(rows: Row[]): number {
  const start = rows.slice(0, 10);
  const known = Math.max(0, ...start.map(({ cells }) => Object.keys(guessMapping(cells)).length));
  return known * 1_000_000 + start.reduce((sum, { cells }) => sum + cells.length, 0);
}

function decode(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (startsWith(bytes, [0xfe, 0xff])) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function toRows(data: unknown[][]): Row[] {
  return data.map((cells, i) => ({ line: i + 1, cells: cells.map(toText) })).filter(({ cells }) => cells.some((c) => c !== ""));
}

// macOS writes umlauts as two characters, which would hide duplicates.
const toText = (cell: unknown) => (cell === null || cell === undefined ? "" : String(cell).normalize("NFC").replace(/\s+/g, " ").trim());
