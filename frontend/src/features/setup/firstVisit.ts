import type { QueryClient } from "@tanstack/react-query";

import type { Me, Tenant } from "../../api/gen";
import { listAreasOptions, listMembersOptions, listUsersOptions } from "../../api/gen/@tanstack/react-query.gen";
import { isSetupOpen } from "./access";

const storageKey = (me: Me, tenant: Tenant) => `setup-seen:${me.user.id}:${tenant.id}`;

// Browsers can refuse storage. Then the visit is remembered until the page is reloaded.
const seen = new Set<string>();

export function rememberSetupSeen(me: Me, tenant: Tenant) {
  const key = storageKey(me, tenant);
  seen.add(key);
  try {
    localStorage.setItem(key, "1");
  } catch {
    // See above.
  }
}

function wasSetupSeen(me: Me, tenant: Tenant) {
  const key = storageKey(me, tenant);
  try {
    return seen.has(key) || localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

// Admins of an empty club see its setup first, but only once: afterwards the overview must stay reachable.
export async function startsWithSetup(queryClient: QueryClient, me: Me, tenant: Tenant): Promise<boolean> {
  if (!isSetupOpen(tenant) || tenant.setup?.skippedSteps.length || wasSetupSeen(me, tenant)) {
    return false;
  }
  const path = { tenantId: tenant.id };
  try {
    const [areas, members, users] = await Promise.all([
      queryClient.ensureQueryData(listAreasOptions({ path })),
      queryClient.ensureQueryData(listMembersOptions({ path })),
      queryClient.ensureQueryData(listUsersOptions({ path })),
    ]);
    return areas.length === 0 && members.length === 0 && users.length <= 1;
  } catch {
    // The overview shows what could not be loaded.
    return false;
  }
}
