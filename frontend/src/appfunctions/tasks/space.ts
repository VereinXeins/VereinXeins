import { createContext, useContext } from "react";

import type { Tenant } from "../../api/gen";
import { canCreateTasks, canManageLabels, taskPath } from "./access";

// Where the components of this app function work. A private space may not exist yet and then has no id.
export type TaskSpace = {
  tenantId?: string;
  isPrivate: boolean;
  canCreate: boolean;
  canManageLabels: boolean;
  taskPath: (id: string) => string;
  /** Resolves to the id of the space and creates the space if necessary. */
  ensure: () => Promise<string>;
};

const TaskSpaceContext = createContext<TaskSpace | undefined>(undefined);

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
    canManageLabels: canManageLabels(tenant),
    taskPath: (id) => taskPath({ id, tenant }),
    ensure: () => Promise.resolve(tenant.id),
  };
}
