// The page People of the happy path: the team. Ana is the forced admin, and Clara is an admin.
import type { PeopleProps, PersonRow } from "../../../aula-cloud-client/src/generated/contract.ts";
import { homePage, openItems } from "./data.ts";
import { ANA, BEN, CLARA, DIEGO } from "./team.ts";

const person = (
  email: string,
  level: PersonRow["level"],
  forced: boolean,
  setBy?: string | null | undefined,
): PersonRow => ({
  id: email,
  email,
  level,
  forced,
  lastAdmin: false,
  levelSet: setBy == null ? null : { person: setBy, time: "2026-12-18T14:05:00.000Z" },
});
const LONG_PERSON = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";

export const people: PeopleProps = {
  ...homePage,
  org: "acme",
  orgName: "Acme",
  openItems,
  people: {
    items: [
      person(ANA, "admin", true),
      person(BEN, "write", false),
      person(CLARA, "admin", false, ANA),
      person(DIEGO, "write", false),
    ],
    total: 4,
    start: 0,
    size: 10,
    previousCursor: null,
    nextCursor: null,
  },
};
/** The page as Ben sees it: he cannot change a level. */
export const peopleOfBen: PeopleProps = { ...people, bar: { ...people.bar, user: BEN, level: "write" } };
/** A page in the middle of the list. */
export const longPeople: PeopleProps = {
  ...people,
  people: {
    items: [
      person(LONG_PERSON, "admin", true),
      ...Array.from({ length: 9 }, (_, at) =>
        person(`person-${String(at + 1)}@acme.test`, "write", false, at === 0 ? LONG_PERSON : null),
      ),
    ],
    total: 34,
    start: 10,
    size: 10,
    previousCursor: "0",
    nextCursor: "20",
  },
};
