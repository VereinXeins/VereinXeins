import { hashKey, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { hasErrorCode } from "../api/errors";
import { reportChangedAccount } from "../features/auth/accountGuard";
import { meQueryKey } from "../features/auth/session";

// These errors can surface on any request, so they are handled here instead of on every page.
export function createAppQueryClient(navigate: (to: "/anmelden" | "/passwort") => void): QueryClient {
  const onError = (err: unknown) => {
    if (hasErrorCode(err, "unauthenticated")) {
      queryClient.setQueryData(meQueryKey, null);
      navigate("/anmelden");
    } else if (hasErrorCode(err, "password_change_required")) {
      navigate("/passwort");
    } else if (hasErrorCode(err, "account_changed")) {
      reportChangedAccount(queryClient);
    }
  };
  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      onError,
      // Loading the own account does not fail after signing out in another tab, it just finds nobody.
      // While no page shows the account yet, the routes lead to the login and remember where the link went.
      onSuccess: (data, query) => {
        if (data === null && query.isActive() && query.queryHash === hashKey(meQueryKey)) {
          navigate("/anmelden");
        }
      },
    }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: (count, err) => !("code" in Object(err)) && count < 2 } },
  });
  return queryClient;
}
