import type { LinkTarget } from "../../shared/linkTarget";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The window of a card was opened on this page, so going back closes it. */
    overPage?: true;
  }
}

export const cardKey = (tenantId: string, taskId: string) => `${tenantId}.${taskId}`;

/** Opens the window of a card over the current page. */
export const cardLink = (tenantId: string, taskId: string) =>
  ({
    to: ".",
    // Otherwise ListItemButton passes "." on as the whole address.
    href: undefined,
    // The components of MUI lose the types of the router, so they take no search but never.
    search: (current: object) => ({ ...current, karte: cardKey(tenantId, taskId) }) as never,
    state: { overPage: true },
    resetScroll: false,
  }) satisfies LinkTarget;

export const findCardLink = (scope: ParentNode, key: string) =>
  [...scope.querySelectorAll<HTMLAnchorElement>('a[href*="karte="]')].find((link) => new URL(link.href).searchParams.get("karte") === key);
