import type { MemberImportRow, TargetGroup } from "../../../api/gen";
import { targetGroupLabel } from "../../../shared/format";
import type { Row } from "./readTable";

export type Field = "firstName" | "lastName" | "targetGroups" | "guardianName" | "email" | "phone";
export type Mapping = Partial<Record<Field, number>>;

export const fieldLabel: Record<Field, string> = {
  firstName: "Vorname",
  lastName: "Nachname",
  targetGroups: "Zielgruppen",
  guardianName: "Elternteil",
  email: "E-Mail-Adresse",
  phone: "Telefon",
};

export const allFields = Object.keys(fieldLabel) as Field[];

// Matched against headings reduced to small letters. Earlier patterns win over later ones. They cover the
// whole heading: "Mailin" is a first name, and "E-Mail erlaubt" holds no address.
const headings: Record<Field, RegExp[]> = {
  firstName: [/^(vornamen?|rufname|firstname|givenname|forename)$/],
  lastName: [/^(nachnamen?|familienname|zuname|lastname|surname|familyname)$/, /^name$/],
  targetGroups: [/^(zielgruppen?|targetgroups?)$/, /^(gruppen?|groups?)$/],
  guardianName: [/^(elternteil|eltern|erziehungsberechtigte[rn]?|guardian(name)?|parents?(name)?|name(des)?elternteils?)$/],
  email: [/^e?mail(adressen?|address)?$/, /^e?mail(adresse|address)?(privat|geschäftlich|dienstlich|eltern|elternteil)$/],
  phone: [/^(telefon|tel|phone)(nr|nummer|number)?$/, /^(telefon|tel|phone|handy|mobil|mobile|mobiltelefon|festnetz)(nr|nummer|number|phone)?(privat|mobil|festnetz|eltern|elternteil)?$/],
};

export function guessMapping(cells: string[]): Mapping {
  const names = cells.map((c) => c.toLowerCase().replace(/[^a-zäöüß]/g, ""));
  const mapping: Mapping = {};
  for (const field of allFields) {
    const column = headings[field].map((pattern) => names.findIndex((n) => pattern.test(n))).find((i) => i >= 0);
    if (column !== undefined) {
      mapping[field] = column;
    }
  }
  return mapping;
}

// Lists often start with a title, so the headings may be further down. A single match can be chance.
export function findHeadings(rows: Row[]): number | undefined {
  const matches = rows.slice(0, 10).map(({ cells }) => Object.keys(guessMapping(cells)).length);
  const best = Math.max(...matches);
  return best >= 2 ? matches.indexOf(best) : undefined;
}

const groupPatterns: Record<TargetGroup, RegExp> = {
  active_child: /^((aktive[rs]?)?kind(er)?(unter14)?)$/,
  active_youth: /^(jugend(liche[rn]?|spieler(in|innen)?)?|aktive[rn]?jugend(liche[rn]?)?)$/,
  active_adult: /^((aktive[rn]?)?erwachsene[rn]?)$/,
  hobby_player: /^hobby(spieler(in|innen)?)?$/,
  passive: /^passiv(e[rs]?)?(mitglied(er)?)?$/,
};

// Unknown names stay as they are, so the server can tell the user about them.
export function parseTargetGroups(cell: string): string[] {
  return cell
    .split(/[,;/+&|]|\sund\s/)
    .map((name) => name.trim())
    .filter((name) => name !== "")
    .map((name) => {
      const word = name.toLowerCase().replace(/[\s-]/g, "");
      const groups = Object.keys(groupPatterns) as TargetGroup[];
      return groups.find((g) => g === word || targetGroupLabel[g] === name || groupPatterns[g].test(word)) ?? name;
    });
}

export function toImportRows(rows: Row[], mapping: Mapping): MemberImportRow[] {
  return rows
    .map(({ line, cells }) => {
      const text = (field: Field) => cells[mapping[field] ?? -1] ?? "";
      return {
        line,
        firstName: text("firstName"),
        lastName: text("lastName"),
        email: text("email"),
        phone: text("phone"),
        guardianName: text("guardianName"),
        targetGroups: parseTargetGroups(text("targetGroups")),
      };
    })
    .filter((r) => r.firstName || r.lastName || r.email || r.phone || r.guardianName || r.targetGroups.length > 0);
}

// Excel drops the first zero of a phone number that is stored as a number.
export const lacksLeadingZero = (phone: string) => /^[1-9]/.test(phone);
