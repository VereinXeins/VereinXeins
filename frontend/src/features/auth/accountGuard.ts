import { skipToken, useQuery, type QueryClient } from "@tanstack/react-query";

import type { Me } from "../../api/gen";
import { meQueryKey } from "./session";

const changedKey = ["accountChanged"] as const;

// All tabs share one session. The server refuses requests that a page sends for an account that is no longer signed in.
export const nameExpectedAccount = (queryClient: QueryClient) => (request: Request) => {
  const me = queryClient.getQueryData<Me | null>(meQueryKey);
  if (me) {
    request.headers.set("X-Expected-Account", String(me.user.id));
  }
  return request;
};

export const reportChangedAccount = (queryClient: QueryClient) => queryClient.setQueryData(changedKey, true);

export const useAccountChanged = () => useQuery<boolean>({ queryKey: changedKey, queryFn: skipToken }).data === true;
