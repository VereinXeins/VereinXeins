import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";

import { createPrivateSpace, type Me, type Tenant } from "../../api/gen";
import { meQueryKey, useMe } from "../../features/auth/session";
import { canCreateTasks, canManageLabels, canManageTasks } from "./access";

// Where the components of this app function work. A private space may not exist yet and then has no id.
export type TaskSpace = {
  tenantId?: string;
  isPrivate: boolean;
  canCreate: boolean;
  /** Of all areas, whether one's own or not. */
  canManage: boolean;
  canManageLabels: boolean;
  /** Resolves to the id of the space and creates the space if necessary. */
  ensure: () => Promise<string>;
};

export const TaskSpaceContext = createContext<TaskSpace | undefined>(undefined);

export const TaskSpaceProvider = TaskSpaceContext.Provider;

export function useTaskSpace(): TaskSpace {
  const space = useContext(TaskSpaceContext);
  if (!space) {
    throw new Error("useTaskSpace used outside a TaskSpaceProvider");
  }
  return space;
}

export function useClubSpace(tenant: Tenant): TaskSpace {
  return {
    tenantId: tenant.id,
    isPrivate: false,
    canCreate: canCreateTasks(tenant),
    canManage: canManageTasks(tenant),
    canManageLabels: canManageLabels(tenant),
    ensure: () => Promise.resolve(tenant.id),
  };
}

export function usePrivateSpace(): TaskSpace {
  const { privateTenantId: tenantId } = useMe();
  const queryClient = useQueryClient();
  return {
    tenantId,
    isPrivate: true,
    canCreate: true,
    canManage: true,
    canManageLabels: true,
    ensure: async () => {
      if (tenantId) {
        return tenantId;
      }
      const { data } = await createPrivateSpace({ throwOnError: true });
      queryClient.setQueryData<Me | null>(meQueryKey, (me) => me && { ...me, privateTenantId: data.tenantId });
      return data.tenantId;
    },
  };
}
