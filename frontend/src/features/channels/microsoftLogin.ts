import type { ParsedLocation } from "@tanstack/react-router";

declare module "@tanstack/react-router" {
  interface HistoryState {
    showMailbox?: boolean;
  }
}

const key = "mailbox-return-path";

// The way leads through Microsoft, so the page to come back to has to survive a new start of the app.
export function goToMicrosoft(url: string, from: ParsedLocation) {
  sessionStorage.setItem(key, from.href);
  window.location.assign(url);
}

export const returnPath = () => sessionStorage.getItem(key);
