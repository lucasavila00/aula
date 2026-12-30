// What the top bar of a page has for each role.
import { type Role, ROLE_RIGHTS, type TopBarData } from "../../../aula-cloud-client/src/generated/contract.ts";

/** The part of the top bar for a person with the role `role`. */
export const barOf = (role: Role): Pick<TopBarData, "rights"> => ({
  rights: ROLE_RIGHTS[role],
});
/** The part of the top bar for a person who is not a member. */
export const NO_RIGHTS: Pick<TopBarData, "rights"> = { rights: [] };
