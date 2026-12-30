import { readFileSync } from "node:fs";

import { findHeadings, guessMapping, parseTargetGroups, toImportRows } from "./columns";
import { readTable } from "./readTable";

const file = (content: BlobPart, name = "liste.csv") => new File([content], name);
const cells = async (content: BlobPart) => (await readTable(file(content))).rows.map((r) => r.cells);

describe("readTable", () => {
  it.each([
    ["semicolons", "Vorname;Nachname\r\nJörg;Müller\r\n"],
    ["commas", "Vorname,Nachname\nJörg,Müller\n"],
    ["tabs", "Vorname\tNachname\nJörg\tMüller"],
    ["a byte order mark", "﻿Vorname;Nachname\nJörg;Müller"],
    ["decomposed umlauts", "Vorname;Nachname\nJörg;Müller"],
  ])("reads CSV with %s", async (_, text) => {
    expect(await cells(text)).toEqual([
      ["Vorname", "Nachname"],
      ["Jörg", "Müller"],
    ]);
  });

  it("finds the separator below a title and despite commas in the cells", async () => {
    expect(await cells("Mitglieder, Stand 2026, TTV\n\nNachname;Zielgruppe\nFantasie;Hobby, Jugend, Passiv")).toEqual([
      ["Mitglieder, Stand 2026, TTV"],
      ["Nachname", "Zielgruppe"],
      ["Fantasie", "Hobby, Jugend, Passiv"],
    ]);
  });

  it("follows a separator line, which counts as a line", async () => {
    const { rows } = await readTable(file("sep=;\r\nAnna;Müller;Hobby, Jugend, Passiv, Erwachsene"));
    expect(rows).toEqual([{ line: 2, cells: ["Anna", "Müller", "Hobby, Jugend, Passiv, Erwachsene"] }]);
  });

  it("refuses a file in which an open quote would swallow members", async () => {
    await expect(readTable(file('Vorname;Nachname;Telefon\nAnna;Meier;"0123\nJan;Schmidt;012345\n'))).rejects.toThrow(/In Zeile 2 der Datei/);
  });

  it("keeps every line despite mixed or old line endings", async () => {
    expect(await cells("Vorname;Nachname;Notiz\r\nAnna;Lang;ok\nJan;Kurz;abc\r\nKai;Wolf;abc\r\n")).toHaveLength(4);
    expect(await cells("sep=;\rAnna;Lang\rJan;Kurz")).toEqual([
      ["Anna", "Lang"],
      ["Jan", "Kurz"],
    ]);
  });

  it("reads a CSV file that starts with PK", async () => {
    expect(await cells("PK-Nr.;Vorname;Nachname")).toEqual([["PK-Nr.", "Vorname", "Nachname"]]);
  });

  it("reads Windows-1252 and UTF-16 as Excel writes them", async () => {
    expect(await cells(new Uint8Array([..."J\xf6rg;M\xfcller \x80"].map((c) => c.charCodeAt(0))))).toEqual([["Jörg", "Müller €"]]);
    const utf16 = new Uint8Array(["﻿Jörg\tMüller"].flatMap((s) => [...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])));
    expect(await cells(utf16)).toEqual([["Jörg", "Müller"]]);
    const bigEndian = utf16.map((_, i) => utf16[i ^ 1] ?? 0);
    expect(await cells(bigEndian)).toEqual([["Jörg", "Müller"]]);
  });

  it("keeps quoted separators and quotes, and counts lines like Excel", async () => {
    const { rows } = await readTable(file('Vorname;Nachname\n"Mia ""Mimi""";"von; Berg"\n\n;\n"Jan\nPeter";Fantasie'));
    expect(rows).toEqual([
      { line: 1, cells: ["Vorname", "Nachname"] },
      { line: 2, cells: ['Mia "Mimi"', "von; Berg"] },
      { line: 5, cells: ["Jan Peter", "Fantasie"] },
    ]);
  });

  it("reads the first filled sheet of an Excel file with its line numbers", async () => {
    const { sheet, rows } = await readTable(file(readFileSync("src/features/members/import/list.testdata.xlsx"), "liste.xlsx"));
    expect(sheet).toBe("Liste 2026");
    expect(rows.map((r) => r.line)).toEqual([2, 4, 5, 7]);

    const at = findHeadings(rows) ?? -1;
    expect(toImportRows(rows.slice(at + 1), guessMapping(rows[at]?.cells ?? []))).toEqual([
      { line: 5, firstName: "Jörg", lastName: "Müller", email: "joerg@example.org", phone: "1711234567", guardianName: "", targetGroups: ["passive"] },
      { line: 7, firstName: "Mia", lastName: "Fantasie", email: "", phone: "0171 5", guardianName: "", targetGroups: ["active_youth", "hobby_player"] },
    ]);
  });

  it("explains what to do with files it cannot read", async () => {
    await expect(readTable(file(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1])))).rejects.toThrow(/im alten Excel-Format/);
    await expect(readTable(file("PK\x03\x04kaputt"))).rejects.toThrow(/lässt sich nicht lesen/);
    await expect(readTable(file("%PDF\0\0"))).rejects.toThrow(/keine Tabelle/);
    await expect(readTable(file(" \n\n"))).rejects.toThrow(/steht nichts/);
    await expect(readTable(file(new Uint8Array(5 * 1024 * 1024 + 1)))).rejects.toThrow(/zu groß/);
  });
});

describe("columns", () => {
  it("recognizes every column of the template", async () => {
    const { rows } = await readTable(file(readFileSync("public/vorlagen/mitglieder.xlsx"), "mitglieder.xlsx"));
    expect(rows).toHaveLength(1);
    expect(guessMapping(rows[0]?.cells ?? [])).toEqual({ firstName: 0, lastName: 1, targetGroups: 2, guardianName: 3, email: 4, phone: 5 });
  });

  it("guesses German and English headings", () => {
    expect(guessMapping(["Nr.", "Name", "Vorname", "Tel.", "E-Mail"])).toEqual({ lastName: 1, firstName: 2, phone: 3, email: 4 });
    expect(guessMapping(["First name", "Last name", "Email address", "Phone", "Guardian", "Target group"])).toEqual({
      firstName: 0, lastName: 1, email: 2, phone: 3, guardianName: 4, targetGroups: 5,
    });
    expect(guessMapping(["Vorname", "Nachname", "E-Mail erlaubt", "E-Mail"]).email).toBe(3);
    expect(guessMapping(["Name", "Nachname", "Handy", "Telefon"])).toEqual({ lastName: 1, phone: 3 });
  });

  it("finds no headings in a list without any", () => {
    expect(findHeadings([{ line: 1, cells: ["Mia", "Fantasie", "mia@example.org"] }])).toBeUndefined();
    expect(findHeadings([{ line: 1, cells: ["Mailin", "Teller"] }])).toBeUndefined();
  });

  it("understands common names of target groups and keeps unknown ones", () => {
    expect(parseTargetGroups("Hobbyspieler, aktive jugendliche; Erwachsene / passiv")).toEqual(["hobby_player", "active_youth", "active_adult", "passive"]);
    expect(parseTargetGroups("Passive Mitglieder und Trainer")).toEqual(["passive", "Trainer"]);
    expect(parseTargetGroups("Aktive Kinder unter 14; Kinder, aktives Kind")).toEqual(["active_child", "active_child", "active_child"]);
    expect(parseTargetGroups("")).toEqual([]);
  });
});
