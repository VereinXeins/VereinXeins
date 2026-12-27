import type { Tenant } from "../../api/gen";

export const setupPath = "einrichtung";

// Only admins get the setup from the server.
export const isSetupOpen = ({ setup }: Tenant) => setup !== undefined && !setup.finished;
