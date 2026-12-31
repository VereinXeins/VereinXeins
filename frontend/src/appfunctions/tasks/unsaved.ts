import { flushSync } from "react-dom";

/** Names what is only on the screen so far. Fields and sections mark it themselves. */
export const unsaved = () => [...new Set([...document.querySelectorAll<HTMLElement>("[data-unsaved]")].map((field) => field.dataset.unsaved))];

/** Asks before something typed is lost. */
export async function mayLeave(saved?: () => Promise<unknown>) {
  const focused = document.activeElement as HTMLElement | null;
  // Leaving a field saves it, or shows that a date is incomplete.
  flushSync(() => focused?.blur());
  await saved?.();
  const texts = unsaved();
  if (texts.length === 0 || window.confirm(`Noch nicht gespeichert: ${texts.join(", ")}. Trotzdem schließen?`)) {
    return true;
  }
  focused?.focus();
  return false;
}
