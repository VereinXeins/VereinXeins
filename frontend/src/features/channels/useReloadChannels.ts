import { useQueryClient } from "@tanstack/react-query";

import { listAuditEntriesQueryKey, listTenantChannelsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../auth/session";

export function useReloadChannels() {
  const path = { tenantId: useTenant().id };
  const queryClient = useQueryClient();
  return () => Promise.all([listTenantChannelsQueryKey({ path }), listAuditEntriesQueryKey({ path })].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
