import type { LinkOptions } from "@tanstack/react-router";

/** A path, or a link that only adds something to the address of the current page. */
export type LinkTarget = string | Pick<LinkOptions, "to" | "href" | "search" | "state" | "resetScroll">;

export const linkProps = (target: LinkTarget) => (typeof target === "string" ? { to: target } : target);
