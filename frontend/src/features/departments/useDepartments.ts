import { useQuery } from "@tanstack/react-query";

import type { Department, DepartmentInfo } from "../../api/gen";
import { listDepartmentsOptions } from "../../api/gen/@tanstack/react-query.gen";
import { standardDepartmentLabel } from "../../shared/format";

// Own departments have names only the tenant knows. Until they are loaded, standard ones already show theirs.
export function useDepartments(tenantId: string) {
  const query = useQuery(listDepartmentsOptions({ path: { tenantId } }));
  const list: DepartmentInfo[] = Array.isArray(query.data) ? query.data : [];
  const nameOf = (key: Department): string =>
    list.find((d) => d.key === key)?.name ?? standardDepartmentLabel[key] ?? (query.isPending ? "…" : "Unbekanntes Ressort");
  return { list, nameOf, isPending: query.isPending, error: query.error };
}
