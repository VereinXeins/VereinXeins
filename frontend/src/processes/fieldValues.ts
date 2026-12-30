import type { Channel, ProcessField, ProcessValues } from "../api/gen";
import { channelInfo } from "../features/channels/channels";
import { formatDate } from "../shared/format";

// What the inputs hold while somebody types. Numbers stay text until they are sent.
export type FieldForm = Record<string, string | string[] | undefined>;

const numberFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 6 });

export const text = (value: unknown) => (typeof value === "string" ? value : "");
export const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is Channel => typeof item === "string" && item in channelInfo) : []);

export function parseNumber(typed: string): number | undefined {
  const cleaned = typed.trim();
  // The server takes numbers up to a billion with six decimals.
  return /^-?\d{1,9}([.,]\d{1,6})?$/.test(cleaned) ? Number(cleaned.replace(",", ".")) : undefined;
}

export function formOf(fields: ProcessField[], values: ProcessValues): FieldForm {
  const form: FieldForm = {};
  for (const { key, kind } of fields) {
    const value = values[key];
    if (kind === "number") {
      form[key] = typeof value === "number" ? String(value).replace(".", ",") : "";
    } else if (kind === "yes_no") {
      form[key] = typeof value === "boolean" ? (value ? "yes" : "no") : "";
    } else if (kind === "channels") {
      form[key] = list(value);
    } else {
      form[key] = text(value);
    }
  }
  return form;
}

// A channel that is already chosen stays on offer, even if the club has dropped it since.
export function channelsFor(fields: ProcessField[], values: ProcessValues, foreseen: Channel[], available: Channel[]): Channel[] {
  const chosen = fields.filter((field) => field.kind === "channels").flatMap((field) => list(values[field.key]));
  return foreseen.filter((channel) => available.includes(channel) || chosen.includes(channel));
}

// Undefined while something required is missing or does not fit.
export function valuesOf(fields: ProcessField[], form: FieldForm, channels: Channel[]): ProcessValues | undefined {
  const values: ProcessValues = {};
  for (const { key, kind, required } of fields) {
    const typed = form[key];
    let value: unknown;
    if (kind === "channels") {
      const chosen = channels.filter((channel) => list(typed).includes(channel));
      value = chosen.length > 0 ? chosen : undefined;
    } else if (kind === "number") {
      value = parseNumber(text(typed));
      if (value === undefined && text(typed).trim()) {
        return undefined;
      }
    } else if (kind === "yes_no") {
      value = typed ? typed === "yes" : undefined;
    } else {
      value = text(typed).trim() || undefined;
    }
    if (value === undefined && required) {
      return undefined;
    }
    if (value !== undefined) {
      values[key] = value;
    }
  }
  return values;
}

export function formatValue({ kind, options = [] }: ProcessField, value: unknown): string | undefined {
  if (kind === "number") {
    return typeof value === "number" ? numberFormat.format(value) : undefined;
  }
  if (kind === "yes_no") {
    return typeof value === "boolean" ? (value ? "Ja" : "Nein") : undefined;
  }
  if (kind === "channels") {
    return list(value).map((channel) => channelInfo[channel].name).join(", ") || undefined;
  }
  if (kind === "date") {
    return text(value) ? formatDate(text(value)) : undefined;
  }
  if (kind === "choice") {
    return options.find((o) => o.key === value)?.label;
  }
  return text(value) || undefined;
}
