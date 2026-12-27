import type { CurrentUser, User } from "../../api/gen";

export const sharedAccountHint = "Diese Person nutzt ihr Konto auch außerhalb dieses Vereins. Name und Passwort kann nur der Betreiber ändern.";

export function canControl(me: CurrentUser, user: User): boolean {
  return !user.shared || me.operator || me.id === user.id;
}
