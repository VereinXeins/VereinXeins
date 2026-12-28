import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";

import { getMe, type Me, type Tenant } from "../../api/gen";

export const meQueryKey = ["me"] as const;

// Resolves to null instead of failing when nobody is signed in, so routes can redirect to the login.
export const meQueryOptions = queryOptions({
  queryKey: meQueryKey,
  queryFn: async (): Promise<Me | null> => {
    const { data, error, response } = await getMe();
    if (response?.status === 401) {
      return null;
    }
    if (error || !data) {
      throw error ?? new Error("GET /api/auth/me failed");
    }
    return data;
  },
  staleTime: 60_000,
  // Another tab may have signed in with a different account.
  refetchOnWindowFocus: "always",
});

export function useMe(): Me {
  const { data } = useSuspenseQuery(meQueryOptions);
  if (!data) {
    throw new Error("useMe used outside an authenticated route");
  }
  return data;
}

// The tenant is part of the URL, so every browser tab works in its own.
export function useTenant(): Tenant {
  const { tenantId } = useParams({ from: "/authed/vereine/$tenantId" });
  const tenant = useMe().tenants.find((t) => t.id === tenantId);
  if (!tenant) {
    throw new Error("useTenant used outside a tenant the account belongs to");
  }
  return tenant;
}
