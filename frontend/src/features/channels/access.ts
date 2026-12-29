import type { Tenant } from "../../api/gen";
import { can } from "../../shared/permissions";

export const canManageChannels = (tenant: Tenant) => can(tenant, "channels.manage");

export const canManageMailbox = (tenant: Tenant) => can(tenant, "mailbox.manage");

export const canSeeChannelsPage = (tenant: Tenant) => canManageChannels(tenant) || canManageMailbox(tenant);
