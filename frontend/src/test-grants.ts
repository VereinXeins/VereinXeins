import type { Grant } from "./api/gen";

const everything = ["members.read", "members.manage", "areas.manage", "channels.manage", "mailbox.manage", "audit.read", "tasks.read", "tasks.create", "tasks.manage", "surveys.create"];

/** For test fixtures. Without permissions the department may do everything. */
export const granted = (department: string, ...permissions: string[]): Grant => ({ department, permissions: permissions.length > 0 ? permissions : everything });
