import "@fontsource-variable/inter";

import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { client } from "./api/gen/client.gen";
import { Providers } from "./app/Providers";
import { createAppQueryClient } from "./app/queryClient";
import { createAppRouter } from "./app/router";
import { nameExpectedAccount } from "./features/auth/accountGuard";

const queryClient = createAppQueryClient((to) => void router.navigate({ to }));
client.interceptors.request.use(nameExpectedAccount(queryClient));
const router = createAppRouter(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
