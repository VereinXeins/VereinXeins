import { useState } from "react";

import { hasErrorCode } from "../api/errors";

// Tracks which version of an item an edit is based on. If someone else changed the item in the meantime, `latest`
// holds the state saved now and the next attempt replaces it, so users decide knowingly.
export function useEditBase<T extends { version: number }>(item: T | undefined, reload: () => Promise<T | undefined>) {
  const [latest, setLatest] = useState<T>();

  const onError = async (error: unknown) => {
    if (hasErrorCode(error, "outdated")) {
      setLatest(await reload().catch(() => undefined));
    }
  };

  return { version: (latest ?? item)?.version ?? 0, latest, onError, forget: () => setLatest(undefined) };
}
