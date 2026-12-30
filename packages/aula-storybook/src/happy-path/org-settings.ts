// The page Settings of the organization of the happy path.
import type { OrgSettingsProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { homePage, openItems } from "./data.ts";
import { barOf } from "./roles.ts";
import { APP, BEN, CLARA, DIEGO } from "./team.ts";

/** The page of the owner. */
export const orgSettings: OrgSettingsProps = {
  ...homePage,
  head: { title: "Settings · Acme · aula-cloud", description: null },
  org: "acme",
  orgName: "Acme",
  openItems,
  app: APP,
  autoJoin: { role: "reader" },
  members: [BEN, CLARA, DIEGO].map((email) => ({ id: email, email })),
};
/** The page of an admin, who has only the first setting. */
export const orgSettingsOfAdmin: OrgSettingsProps = {
  ...orgSettings,
  bar: { ...homePage.bar, user: CLARA, ...barOf("admin") },
  members: null,
};
