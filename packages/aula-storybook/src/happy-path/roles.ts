// What the top bar of a page has for each role: the rights of `crates/aula-cloud-contract/src/access.rs`.
import type { Right, Role, TopBarData } from "../../../aula-cloud-client/src/generated/contract.ts";

const WRITER: readonly Right[] = [
  "makeProject",
  "renameProject",
  "push",
  "renameDraft",
  "publishDraft",
  "closeDraft",
  "setFixes",
  "closeIssue",
  "closeComment",
  "retryRun",
  "stopRun",
  "moveRun",
  "export",
  "useNarrationUrl",
];
const ADMIN: readonly Right[] = [
  ...WRITER,
  "readArchived",
  "archiveProject",
  "changeVisibility",
  "readAllNarration",
  "changeRoles",
  "changeOrgSettings",
];
const RIGHTS: Readonly<Record<Role, readonly Right[]>> = {
  reader: [],
  writer: WRITER,
  admin: ADMIN,
  owner: [...ADMIN, "renameOrg", "transferOrg"],
};

/** The part of the top bar for a person with the role `role`. */
export const barOf = (role: Role): Pick<TopBarData, "rights" | "orgSettings"> => ({
  rights: RIGHTS[role],
  orgSettings: role === "admin" || role === "owner",
});
/** The part of the top bar for a person who is not a member. */
export const NO_RIGHTS: Pick<TopBarData, "rights" | "orgSettings"> = { rights: [], orgSettings: false };
