import { Navigate, Outlet, useParams } from "@tanstack/react-router";

import type { Tenant } from "../api/gen";
import { TaskSpaceProvider, useClubSpace } from "../appfunctions/tasks/space";
import { useMe } from "../features/auth/session";

// Membership can end while a page is open. The key discards open dialogs when the tenant changes.
export function TenantOutlet() {
  const { tenantId } = useParams({ from: "/authed/vereine/$tenantId" });
  const tenant = useMe().tenants.find((t) => t.id === tenantId);
  return tenant ? <Club key={tenantId} tenant={tenant} /> : <Navigate to="/" />;
}

function Club({ tenant }: { tenant: Tenant }) {
  return (
    <TaskSpaceProvider value={useClubSpace(tenant)}>
      <Outlet />
    </TaskSpaceProvider>
  );
}
