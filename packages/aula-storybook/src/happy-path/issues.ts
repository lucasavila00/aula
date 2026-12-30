// The issues on the video of the happy path. Three are on version 2: the draft fixes those of Ben and of Diego, and that of
// Clara loses its paragraph. The team then watches version 3 and writes the others.
import type {
  ClosedIssue,
  ClosedIssues,
  IssueAnswer,
  DraftIssue,
  DraftSays,
  IssuesProps,
  ListedIssue,
  Platform,
  OpenIssue,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import type { Issue } from "../../../aula-cloud-client/src/page-texts.ts";
import { NARRATOR, PARAGRAPHS } from "./paragraphs.ts";
import { spansOf } from "./spans.ts";
import { ADDRESS, ANA, BEN, CLARA, DIEGO, PROJECT_NAME, VIDEO, VIDEO_TITLE, videoLinkOf } from "./team.ts";

/** The paragraph `number` of the chapter `chapterNumber`. */
export function paragraphOf(chapterNumber: number, number: number) {
  const found = PARAGRAPHS.find((one) => one.chapterNumber === chapterNumber && one.number === number);
  if (found == null)
    throw new Error(`the video has no paragraph ${String(number)} in chapter ${String(chapterNumber)}`);
  return found;
}

const LONG_EMAIL = "maximiliana.featherstonehaugh-cholmondeley@international-training.acme.test";

type Place = readonly [chapterNumber: number, number: number];
type Told = readonly [
  id: string,
  person: string,
  time: string,
  place: Place,
  text: string,
  platform?: Platform | null | undefined,
];

const issueOf = ([id, person, time, [chapterNumber, number], text, platform]: Told): Issue => {
  const { chapter, text: paragraph } = paragraphOf(chapterNumber, number);
  return {
    id: `${id}-6b1d-4e8a-a3f7-2c90d5e41b86`,
    linkId: VIDEO,
    chapter,
    paragraph,
    text,
    person,
    platform: platform ?? "web",
    time: `2026-12-${time}:00.000Z`,
  };
};

/** The answer of a published draft. */
const BY_VERSION_2: IssueAnswer = {
  kind: "draft",
  branch: "ben-equity-video-1217",
  name: "Add the equity video",
  version: 2,
};

/** The issue on the video, at its paragraph. */
const inVideo = (told: Told): OpenIssue => {
  const { chapter, number, starts } = paragraphOf(...told[3]);
  return { ...issueOf(told), place: { chapter, number, seconds: starts[NARRATOR] } };
};

const MONEY_ABOVE: Told = [
  "a4c81f37",
  BEN,
  "18T09:20",
  [3, 1],
  "What happens to the money above the line? The video says only that it is uninsured. Say that people can lose it.",
];
/** The issue that the draft fixes. */
const moneyAbove: Issue = issueOf(MONEY_ABOVE);

/** A paragraph of version 2. The draft says “and no bank's limit rises” in its place. */
const BEFORE_THE_DRAFT =
  "These deposit networks split one large balance into pieces at many banks, each under that bank's own limit. The money spreads out, and the limit stays the same.";
/** The issue that loses its paragraph when the draft is published. */
const whichLimit: Issue = {
  ...issueOf([
    "5e0b92d6",
    CLARA,
    "18T09:41",
    [3, 4],
    "Which limit stays the same: the limit of the bank, or the limit of the account? I watched this part two times.",
  ]),
  paragraph: BEFORE_THE_DRAFT,
};
/** The issue on the same paragraph that the draft fixes. */
const noLimitRises: Issue = {
  ...issueOf([
    "7d15c0be",
    DIEGO,
    "18T10:02",
    [3, 4],
    "“The limit” is not clear here. Say that no bank gets a higher limit.",
  ]),
  paragraph: BEFORE_THE_DRAFT,
};
/** The issues that the draft closes: one whose paragraph the draft keeps, and one whose paragraph it changes. `link` is the
 * page of the video of the draft. */
export const issuesOfPage = (link: string): readonly DraftIssue[] => {
  const [kept, changed] = [paragraphOf(3, 1), paragraphOf(3, 4)];
  return [
    {
      ...moneyAbove,
      title: VIDEO_TITLE,
      says: {
        kind: "same",
        chapter: kept.chapter,
        number: 1,
        seconds: kept.starts[NARRATOR],
        link: `${link}?at=${kept.chapter}.1`,
      },
    },
    {
      ...noLimitRises,
      title: VIDEO_TITLE,
      says: {
        kind: "changed",
        ...spansOf(noLimitRises.paragraph, changed.text),
        chapter: changed.chapter,
        number: 4,
        seconds: changed.starts[NARRATOR],
        link: `${link}?at=${changed.chapter}.4`,
      },
    },
  ];
};
export const lostIssue: OpenIssue = { ...whichLimit, place: null };

const AFTER_VERSION_3: readonly Told[] = [
  ["c7d3e05b", DIEGO, "20T08:55", [1, 1], "The names of the two columns come after ten seconds. Show them at once."],
  ["18fa6c42", CLARA, "20T09:02", [1, 6], "Too fast."],
  [
    "92b47e1d",
    BEN,
    "21T10:17",
    [1, 6],
    "I also think that this part is too fast. The hole appears, the new deposits come in, and then the next chapter starts. Wait two seconds after “The hole stays the same size.”",
  ],
  [
    "e36d0a98",
    DIEGO,
    "20T09:06",
    [2, 4],
    "The screen says “SocGen” and the narrator says “Société Générale”. Use one name.",
  ],
  [
    "4b9f71c0",
    BEN,
    "21T10:20",
    [2, 7],
    "The 13.5% is from the report of July 2022. Show the month and the year below the number.",
    "mcp",
  ],
  [
    "d05a83e7",
    CLARA,
    "22T14:31",
    [4, 5],
    "There are many new names here at one time: AT1, Tier 2, FINMA and the clause.\n\nCan we show the order of the claims as a small list, and mark the one that the narrator talks about? The list is already in the first part of this chapter, so people know it.",
  ],
  [
    "70c2b8f4",
    DIEGO,
    "22T15:48",
    [5, 4],
    "The last sentence goes away before the video ends. Keep it on the screen until the end.",
  ],
];
/** The open issues on version 3, in the order of the page: the one that lost its paragraph is first. */
export const issues: readonly OpenIssue[] = [lostIssue, ...AFTER_VERSION_3.map(inVideo)];

const MORE: readonly Told[] = [
  [
    "0d94e6a3",
    BEN,
    "20T11:12",
    [1, 2],
    "Say “the money of the owners” here one time. Equity is a new word for many people.",
  ],
  ["b61f3c58", CLARA, "20T09:01", [1, 3], "Why fifteen dollars? Ten is easier to count."],
  ["37e8a0d9", DIEGO, "20T08:58", [1, 4], "The dots are hard to see on my phone."],
  [
    "f2490b7c",
    CLARA,
    "22T14:20",
    [1, 5],
    "The first payment leaves before the narrator says “payments fall due”. Start it one second later.",
    "mcp",
  ],
  ["8ca5d713", BEN, "20T11:15", [2, 1], "Say in which country this is. Not everybody knows Credit Suisse."],
  ["6e17f4b2", DIEGO, "20T09:03", [2, 2], "The text on the left covers the name of the bank."],
  [
    "a90d25ce",
    CLARA,
    "22T14:24",
    [2, 3],
    "Give one number for “below their value”: for example, 80 for a loan of 100.",
  ],
  [
    "23b6c98f",
    BEN,
    "21T10:26",
    [2, 5],
    "The pipe of the emergency money looks the same as the pipe of the new deposits. Put a label on it.",
  ],
  [
    "dd7081e4",
    DIEGO,
    "20T09:09",
    [3, 2],
    "Say “leave first and wait for answers later” before the picture, not after it.",
  ],
  ["51c4fa06", CLARA, "22T14:28", [3, 5], "Show the dates on the screen. I lost the order of the events here."],
  [
    "7f3e9b2a",
    ANA,
    "21T16:05",
    [4, 2],
    "We go from banks to a company that makes cars. Say first that this order is the same for each company.",
  ],
  [
    "c815d06b",
    DIEGO,
    "22T15:44",
    [5, 2],
    "230 appeals of how many investors? Without the total, I do not know if this is a large number.",
  ],
];
const at = (told: Told): number => paragraphOf(...told[3]).starts[NARRATOR] ?? 0;
/** Twenty open issues. */
export const manyIssues: readonly OpenIssue[] = [
  lostIssue,
  ...[...AFTER_VERSION_3, ...MORE].toSorted((one, other) => at(one) - at(other)).map(inVideo),
];
/** An issue of a person with a long email, and one of two paragraphs from their agent. */
export const longEmail: readonly OpenIssue[] = [
  inVideo(["9e4d20ab", LONG_EMAIL, "20T09:15", [1, 2], "Too fast."]),
  inVideo([
    "2f8c61d7",
    LONG_EMAIL,
    "20T09:20",
    [1, 2],
    "The word “cushion” is new here.\n\nSay first what it is for, and then show the number.",
    "mcp",
  ]),
];

/** Ten issues that a draft closes, on four videos: the draft keeps, changes or removes the paragraph of each. */
export const tenOfDraft = (link: string): readonly DraftIssue[] =>
  [...AFTER_VERSION_3, ...MORE].slice(0, 10).map((told, index): DraftIssue => {
    const issue = issueOf(told);
    const video = Math.floor(index / 3);
    const title = [VIDEO_TITLE, "What Is a Bond?", "How a Central Bank Sets a Rate", "What Is Equity?"][video] ?? "";
    const place = {
      chapter: issue.chapter,
      number: told[3][1],
      seconds: at(told),
      link: `${link}?at=${issue.chapter}.${String(told[3][1])}`,
    };
    const says: DraftSays =
      index % 3 === 2
        ? { kind: "gone" }
        : index % 3 === 1
          ? { kind: "changed", ...spansOf(issue.paragraph, `Now, slowly: ${issue.paragraph}`), ...place }
          : { kind: "same", ...place };
    return { ...issue, linkId: `video-${String(video)}`, title, says };
  });

/** The closed issues `items`, of a list of `count`: its first page. */
const closedList = (items: readonly ClosedIssue[], count: number): ClosedIssues => ({
  count,
  page: { items, total: count, start: 0, size: 50, previousCursor: null, nextCursor: count > 50 ? "50" : null },
});

/** The closed issues on the video: a person closed one, and version 2 fixed two. The video does not say the paragraph of
 * the last one any more. */
const CLOSED: readonly ClosedIssue[] = [
  {
    ...inVideo(["6c02fb9a", DIEGO, "17T15:30", [2, 1], "Can the video say the name of the host?"]),
    answer: {
      kind: "person",
      person: ANA,
      text: "We do not have his permission. The sources are in the description of the video.",
    },
    closed: "2026-12-18T11:04:00.000Z",
  },
  {
    ...inVideo(["d8a71e34", CLARA, "16T10:12", [1, 2], "Show the word “equity” when the narrator says it."]),
    answer: BY_VERSION_2,
    closed: "2026-12-17T10:00:00.000Z",
  },
  {
    ...issueOf(["40be95c7", BEN, "16T09:48", [1, 3], "Is this true for each bank?"]),
    paragraph: "Each bank has the same two columns.",
    place: null,
    answer: BY_VERSION_2,
    closed: "2026-12-17T10:00:00.000Z",
  },
];
export const closedOfVideo: ClosedIssues = closedList(CLOSED, CLOSED.length);
export const manyClosed: ClosedIssues = closedList(
  Array.from({ length: 50 }, (_, index) => CLOSED[index % CLOSED.length])
    .filter((one) => one != null)
    .map((one, index) => ({ ...one, id: `${String(index).padStart(8, "0")}${one.id.slice(8)}` })),
  120,
);

/** The issues of the tab Issues, with the video of each. */
const listed = (of: readonly OpenIssue[], state: (index: number) => ListedIssue["state"]): readonly ListedIssue[] =>
  of.map(({ place, ...issue }, index) => ({
    ...issue,
    address: ADDRESS,
    projectName: PROJECT_NAME,
    title: VIDEO_TITLE,
    at:
      place == null
        ? { kind: "noSentence" }
        : {
            kind: "sentence",
            link: `${videoLinkOf(ADDRESS, VIDEO)}?at=${place.chapter}.${String(place.number)}`,
            seconds: place.seconds,
          },
    state: state(index),
  }));

/** An issue on a video that Ana deleted. */
const ofDeleted: ListedIssue = {
  id: "1b6ed924-6b1d-4e8a-a3f7-2c90d5e41b86",
  address: ADDRESS,
  projectName: PROJECT_NAME,
  linkId: "what-is-inflation",
  title: "What Is Inflation?",
  chapter: "the-price-of-bread",
  paragraph: "In nineteen ninety, the same bread cost less than half of that.",
  text: "Say in which country. The price of bread is not the same everywhere.",
  person: BEN,
  platform: "web",
  time: "2026-12-16T13:12:00.000Z",
  at: { kind: "noVideo" },
  state: { kind: "open", drafts: [] },
};

/** The first page of a list of `total` issues, 50 on each page. */
const pageOf = (items: readonly ListedIssue[], total: number): IssuesProps["issues"] => ({
  items,
  total,
  start: 0,
  size: 50,
  previousCursor: null,
  nextCursor: total > items.length ? "50" : null,
});

const newest = (of: readonly OpenIssue[]): readonly OpenIssue[] =>
  of.toSorted((one, other) => other.time.localeCompare(one.time));

/** The open issues of the project: a draft closes the second one, two drafts the third one. The last ones lost their
 * sentence and their video. */
const OPEN: readonly ListedIssue[] = [
  ...listed(newest(issues), (index) => ({
    kind: "open",
    drafts: [
      { branch: "clara-names-1222", name: "Shorter names on the screen" },
      { branch: "ben-dates-1222", name: "Show the dates of the numbers" },
    ].slice(0, index === 1 ? 1 : index === 2 ? 2 : 0),
  })),
  ofDeleted,
];
const ofOnboarding = (id: string, person: string, time: string, seconds: number, text: string): ListedIssue => ({
  id,
  address: "team-onboarding",
  projectName: "Team onboarding",
  linkId: "first-day",
  title: "Your First Day",
  chapter: "your-accounts",
  paragraph: "Ask for your accounts before the end of the first day.",
  text,
  person,
  platform: "web",
  time,
  at: { kind: "sentence", link: `${videoLinkOf("team-onboarding", "first-day")}?at=your-accounts.1`, seconds },
  state: { kind: "open", drafts: [] },
});
/** The open issues of all the projects: those of the project, and two of another one. */
export const openIssuesOfAll: IssuesProps["issues"] = pageOf(
  [
    ofOnboarding(
      "7c1f3c52-0f5e-4b0a-9d0c-5a1c7e2b9f10",
      CLARA,
      "2026-12-22T16:20:00.000Z",
      41,
      "Say who gives the accounts. New people ask me each week.",
    ),
    ...OPEN,
    ofOnboarding(
      "9e4d2b61-3a77-4c1e-8f25-6b0d9c3a7e21",
      BEN,
      "2026-12-15T10:05:00.000Z",
      62,
      "The list of the accounts is too small on a phone.",
    ),
  ],
  OPEN.length + 2,
);
export const openIssues: IssuesProps["issues"] = pageOf(OPEN, OPEN.length);
/** The first page of 120 open issues. */
export const manyOpenIssues: IssuesProps["issues"] = pageOf(
  Array.from({ length: 50 }, (_, index) => OPEN[index % OPEN.length])
    .filter((one) => one != null)
    .map((one, index) => ({ ...one, id: `${String(index).padStart(8, "0")}${one.id.slice(8)}` })),
  120,
);
/** The closed issues of the project: those of the video, and one of a deleted video. */
export const closedIssues: IssuesProps["issues"] = pageOf(
  [
    ...CLOSED.flatMap(({ answer, closed, ...issue }) =>
      listed([issue], () => ({ kind: "closed", answer, time: closed })),
    ),
    {
      ...ofDeleted,
      id: "b3905d1f-6b1d-4e8a-a3f7-2c90d5e41b86",
      person: CLARA,
      text: "The bread is too small on my phone.",
      time: "2026-12-15T08:20:00.000Z",
      state: {
        kind: "closed",
        answer: { kind: "person", person: ANA, text: "The bread now has the full height of the video." },
        time: "2026-12-16T09:00:00.000Z",
      },
    },
  ],
  CLOSED.length + 1,
);
export const noIssues: IssuesProps["issues"] = pageOf([], 0);
