// The page People of the happy path: the team, and one person who is invited. Ana is the owner, Clara is an admin, and Diego is
// a reader.
import type { PeopleProps, PersonRow } from "aula-cloud-client/contract";
import { homePage, openItems } from "./data.ts";
import { ANA, BEN, CLARA, DIEGO } from "./team.ts";

const person = (email: string, role: PersonRow["role"], setBy?: string | null | undefined): PersonRow => ({
  id: email,
  email,
  role,
  roleSet: setBy == null ? null : { person: setBy, time: "2026-12-18T14:05:00.000Z" },
  removable: role !== "owner",
});
const invited = (email: string, role: PersonRow["role"], by: string): PersonRow => ({
  ...person(email, role, by),
  id: null,
  removable: false,
});
const LONG_PERSON = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
const LONG_INVITED = "bernadette.montgomery-castellanos@international-division.acme-corporation.test";

export const people: PeopleProps = {
  ...homePage,
  org: "acme",
  orgName: "Acme",
  openItems,
  knownEmails: "/acme/people/known-emails",
  people: {
    items: [
      person(ANA, "owner"),
      person(BEN, "writer"),
      person(CLARA, "admin", ANA),
      person(DIEGO, "reader", CLARA),
      invited("elena@acme.test", "writer", ANA),
    ],
    total: 5,
    start: 0,
    size: 10,
    previousCursor: null,
    nextCursor: null,
  },
};
/** A page in the middle of the list. */
export const longPeople: PeopleProps = {
  ...people,
  people: {
    items: [
      person(LONG_PERSON, "owner"),
      invited(LONG_INVITED, "reader", LONG_PERSON),
      ...Array.from({ length: 8 }, (_, at) =>
        person(
          `person-${String(at + 1)}@acme.test`,
          at === 2 ? "admin" : at % 3 === 1 ? "reader" : "writer",
          at < 3 ? LONG_PERSON : null,
        ),
      ),
    ],
    total: 34,
    start: 10,
    size: 10,
    previousCursor: "0",
    nextCursor: "20",
  },
};
