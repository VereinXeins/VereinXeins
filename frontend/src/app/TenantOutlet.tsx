import { Navigate, Outlet, useParams } from "@tanstack/react-router";

import { useMe } from "../features/auth/session";

// Membership can end while a page is open. The key discards open dialogs when the tenant changes.
export function TenantOutlet() {
  const { tenantId } = useParams({ from: "/authed/vereine/$tenantId" });
  const isMember = useMe().tenants.some((t) => t.id === tenantId);
  return isMember ? <Outlet key={tenantId} /> : <Navigate to="/" />;
}
