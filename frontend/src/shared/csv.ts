// Spreadsheets run cells that start like this as formulas, and some of the texts come from strangers.
const formula = /^\s*[=+\-@]/;

export const csvText = (text: string) => (formula.test(text) ? `'${text}` : text);

// Semicolon and byte order mark are what a German Excel needs to open the file correctly.
export const toCsv = (rows: string[][]) => "﻿" + rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(";") + "\r\n").join("");

export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").trim()}.csv`;
  link.click();
  // Some browsers only start reading the file after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
