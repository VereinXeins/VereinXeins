import { useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import type { Tenant } from "../api/gen";
import { useMe } from "../features/auth/session";

const storageKey = "tenant";

// Pages without a tenant in the URL keep showing the last one. Session storage is separate for every tab.
export function useCurrentTenant(): Tenant | undefined {
  const { tenants } = useMe();
  const { tenantId } = useParams({ strict: false });
  const byId = (id: string | null | undefined) => tenants.find((t) => t.id === id);
  const opened = byId(tenantId);
  const openedId = opened?.id;

  useEffect(() => {
    if (openedId) {
      sessionStorage.setItem(storageKey, openedId);
    }
  }, [openedId]);

  return opened ?? byId(sessionStorage.getItem(storageKey)) ?? tenants[0];
}
