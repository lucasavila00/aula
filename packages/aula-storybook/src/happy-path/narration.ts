// The page Narration of the happy path: the voices that the builds and the computers of the team used from 23 November to
// 22 December.
import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import type {
  DayCost,
  NarrationProps,
  PlanUse,
  SpeechCall,
  VoiceCost,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import { plain } from "../cloud/plain.ts";
import { homePage, openItems } from "./data.ts";
import { ADDRESS, ANA, BEN, CLARA, DIEGO, PROJECT_NAME } from "./team.ts";

const LONG_PERSON = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
/** The people with a cost, the one with the highest cost first. */
const SPEAKERS = [CLARA, ANA, LONG_PERSON, BEN, DIEGO, "eva@acme.test", "farid@acme.test", "gil@acme.test"];
const ZOEY = "acme/zoey";
const MATEO = "acme/mateo";

/** The 30 days until 22 December. */
const DATES = Array.from({ length: 30 }, (_, at) =>
  at < 8 ? `2026-11-${String(at + 23)}` : `2026-12-${String(at - 7).padStart(2, "0")}`,
);
/** What a person used on a day: nothing at the weekend, and another amount on each day. */
const costOf = (person: number, at: number): number =>
  at % 7 > 4 || (at * 3 + person * 5) % 4 === 0 ? 0 : ((at * 37 + person * 53) % 90) / (28 * (person + 1));
const daysOf = (people: readonly string[]): readonly DayCost[] =>
  DATES.map((day, at) => ({
    day,
    people: people
      .map((person) => ({ person, cost: costOf(SPEAKERS.indexOf(person), at) }))
      .filter(({ cost }) => cost > 0)
      .toSorted((a, b) => a.person.localeCompare(b.person)),
  }));
/** The costs of the voices, with the sum of the days. */
const voicesOf = (days: readonly DayCost[]): readonly VoiceCost[] => {
  const total = days.flatMap(({ people }) => people).reduce((sum, { cost }) => sum + cost, 0);
  return [
    { voice: ZOEY, cost: total * 0.62 },
    { voice: MATEO, cost: total * 0.3 },
    { voice: "international-division/the-narrator-of-the-annual-report", cost: total * 0.08 },
  ];
};

const COMPUTER = { kind: "computer" } as const;
const runAt = (run: number): SpeechCall["from"] => ({
  kind: "build",
  name: `Run ${String(run)}`,
  href: cloudApp.href({
    to: "/{org}/projects/{address}/runs/{run}",
    params: { org: "acme", address: ADDRESS, run },
  }),
});
type Call = readonly [
  time: string,
  person: string,
  voice: string,
  text: string,
  from: SpeechCall["from"],
  result: SpeechCall["result"],
  cost: number,
];
const CALLS: readonly Call[] = [
  ["22T16:58", CLARA, ZOEY, "A bank does not keep your money in a drawer.", runAt(418), "new", 0.0041],
  ["22T16:58", CLARA, ZOEY, "It lends most of it to other people.", runAt(418), "new", 0.0034],
  ["22T16:58", CLARA, ZOEY, "So what happens when everyone wants it back on the same day?", runAt(418), "cached", 0],
  ["22T15:20", ANA, MATEO, "The insured line is at 250,000 dollars.", COMPUTER, "new", 0.0038],
  [
    "22T15:19",
    LONG_PERSON,
    "international-division/the-narrator-of-the-annual-report",
    "Each person of the international division who uses a computer that belongs to the company needs the second key, also when they work at home, when they travel to another office, or when they only read the messages of their team on a telephone that they share with another person of the same office, because the second key protects the account and not the computer.",
    COMPUTER,
    "new",
    0.0312,
  ],
  ["22T15:19", ANA, MATEO, "Above the line, the bank owes you the money, and nobody else does.", COMPUTER, "failed", 0],
  ["22T11:02", BEN, ZOEY, "Equity is what is left when the bank has paid all its debts.", runAt(402), "new", 0.0052],
  ["21T18:44", DIEGO, ZOEY, "The launch is on Tuesday.", runAt(397), "new", 0.0024],
  ["21T18:44", DIEGO, ZOEY, "You can try the new card for free.", runAt(397), "cached", 0],
  ["21T09:10", ANA, ZOEY, "Bonds pay a fixed amount each year.", runAt(391), "cached", 0],
];
const callsOf = (person: string | null | undefined): readonly SpeechCall[] =>
  CALLS.filter(([, by]) => person == null || by === person).map(([time, by, voice, text, from, result, cost]) => ({
    time: `2026-12-${time}:00.000Z`,
    person: by,
    voice,
    text,
    from,
    result,
    cost,
  }));

const planOf = (hour: number, day: number, week: number): readonly PlanUse[] => [
  { period: "hour", used: hour, limit: 4, again: null },
  { period: "day", used: day, limit: 10, again: null },
  { period: "week", used: week, limit: 30, again: null },
];
const all = daysOf(SPEAKERS);
const page = { ...homePage, org: "acme", orgName: "Acme", openItems };

/** Ana, an admin, looks at all the people. */
export const narration: NarrationProps = {
  ...page,
  plan: planOf(1.2, 3.85, 21.4),
  people: { me: ANA, others: SPEAKERS.filter((person) => person !== ANA).map((email) => ({ id: email, email })) },
  person: null,
  days: all,
  voices: voicesOf(all),
  calls: { items: callsOf(null), previousCursor: null, nextCursor: "after:1" },
};
const ofBen = daysOf([BEN]);
/** Ben, who has the level Write, sees only his own use. The project of his build is archived. */
export const narrationOfMember: NarrationProps = {
  ...narration,
  bar: { ...homePage.bar, level: "write", user: BEN },
  plan: planOf(0.0052, 0.0052, 2.3),
  people: null,
  person: BEN,
  days: ofBen,
  voices: voicesOf(ofBen).slice(0, 2),
  calls: {
    items: callsOf(BEN).map((call) => ({ ...call, from: { kind: "hidden" } })),
    previousCursor: null,
    nextCursor: null,
  },
};
/** Ana used all of the hour and of the day. */
export const fullPlan: NarrationProps = {
  ...narration,
  plan: [
    { period: "hour", used: 4.12, limit: 4, again: "2026-12-22T17:36:00.000Z" },
    { period: "day", used: 10.03, limit: 10, again: "2026-12-23T11:05:00.000Z" },
    { period: "week", used: 21.4, limit: 30, again: null },
  ],
};
/** Nobody of the organization used a voice. */
export const noNarration: NarrationProps = {
  ...narration,
  plan: planOf(0, 0, 0),
  people: { me: ANA, others: [] },
  days: daysOf([]),
  voices: [],
  calls: { items: [], previousCursor: null, nextCursor: null },
};
/** Ana with code mode off: a build has the name of its project. */
export const narrationPlain: NarrationProps = {
  ...plain(narration),
  calls: {
    ...narration.calls,
    items: narration.calls.items.map((call) => ({
      ...call,
      from:
        call.from.kind !== "build"
          ? call.from
          : { kind: "build", name: PROJECT_NAME, href: `/acme/projects/${ADDRESS}` },
    })),
  },
};
