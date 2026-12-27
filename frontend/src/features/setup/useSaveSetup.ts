import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { Me, TenantSetup } from "../../api/gen";
import { updateTenantSetupMutation, listAuditEntriesQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { hasErrorCode } from "../../api/errors";
import { meQueryKey, useTenant } from "../auth/session";

export function useSaveSetup() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const path = { tenantId: tenant.id };
  const mutation = useMutation({
    ...updateTenantSetupMutation(),
    onSuccess: (setup) => {
      queryClient.setQueryData<Me | null>(meQueryKey, (me) => me && { ...me, tenants: me.tenants.map((t) => (t.id === tenant.id ? { ...t, setup } : t)) });
      void queryClient.invalidateQueries({ queryKey: listAuditEntriesQueryKey({ path }) });
    },
    onError: (error) => (hasErrorCode(error, "outdated") ? queryClient.invalidateQueries({ queryKey: meQueryKey }) : undefined),
  });

  const save = (change: Partial<TenantSetup>, onSaved: () => void) => {
    if (tenant.setup) {
      mutation.mutate({ path, body: { ...tenant.setup, ...change } }, { onSuccess: onSaved });
    }
  };
  return { save, isPending: mutation.isPending, error: mutation.error, reset: mutation.reset };
}
