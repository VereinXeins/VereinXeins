import type { LinkTarget } from "./linkTarget";

// Something the person has to do, wherever it comes from. Each source translates its own data.
export type Todo = {
  key: string;
  to: LinkTarget;
  title: string;
  dueDate?: string;
  notes: string[];
  isPrivate?: boolean;
  steps?: { id: string; title: string; dueDate?: string }[];
};

// Keeps the order of the sources within a day. What has no due date comes last.
export const byDueDate = (a: { dueDate?: string }, b: { dueDate?: string }) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
