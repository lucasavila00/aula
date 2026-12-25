// The comments on the video of the happy path. Two are on version 2: the draft fixes the one of Ben, and it
// changes the paragraph of the one of Clara. The team then watches version 3 and writes the others.
import type {
  ClosedComment,
  ClosedComments,
  Comment,
  DraftComment,
  DraftSays,
  Platform,
  OpenComment,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import { NARRATOR, PARAGRAPHS } from "./paragraphs.ts";
import { ANA, BEN, CLARA, DIEGO, VIDEO, VIDEO_TITLE } from "./team.ts";

/** The paragraph `number` of the chapter `chapterNumber`. */
function paragraphOf(chapterNumber: number, number: number) {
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

const commentOf = ([id, person, time, [chapterNumber, number], text, platform]: Told): Comment => {
  const { chapter, text: paragraph } = paragraphOf(chapterNumber, number);
  return {
    id: `${id}-6b1d-4e8a-a3f7-2c90d5e41b86`,
    video: VIDEO,
    chapter,
    paragraph,
    text,
    person,
    platform: platform ?? "web",
    time: `2026-12-${time}:00.000Z`,
  };
};

/** The comment on the video, at its paragraph. */
const inVideo = (told: Told): OpenComment => {
  const { chapter, number, starts } = paragraphOf(...told[3]);
  return { ...commentOf(told), place: { chapter, number, seconds: starts[NARRATOR] } };
};

const MONEY_ABOVE: Told = [
  "a4c81f37",
  BEN,
  "18T09:20",
  [3, 1],
  "What happens to the money above the line? The video says only that it is uninsured. Say that people can lose it.",
];
/** The comment that the draft fixes. */
export const moneyAbove: Comment = commentOf(MONEY_ABOVE);

/** The comment that lost its paragraph: the draft says “and no bank's limit rises”. */
const whichLimit: Comment = {
  ...commentOf([
    "5e0b92d6",
    CLARA,
    "18T09:41",
    [3, 4],
    "Which limit stays the same: the limit of the bank, or the limit of the account? I watched this part two times.",
  ]),
  paragraph:
    "These deposit networks split one large balance into pieces at many banks, each under that bank's own limit. The money spreads out, and the limit stays the same.",
};
/** The comments of the pages of the draft and of its video: `link` is the page of the video of the draft. */
export const commentsOfPage = (link: string): readonly DraftComment[] => {
  const paragraph = paragraphOf(3, 4);
  return [
    {
      ...moneyAbove,
      title: VIDEO_TITLE,
      closes: true,
      says: { kind: "same", chapter: moneyAbove.chapter, number: 1, link: `${link}?at=${moneyAbove.chapter}.1` },
    },
    {
      ...whichLimit,
      title: VIDEO_TITLE,
      closes: false,
      says: {
        kind: "changed",
        text: paragraph.text,
        chapter: paragraph.chapter,
        number: 4,
        link: `${link}?at=${paragraph.chapter}.4`,
      },
    },
  ];
};
/** The comments below the video of the draft: also the one whose paragraph the draft keeps. */
export const commentsBelowDraft = (link: string): readonly DraftComment[] => {
  const kept = commentOf(["7d15c0be", DIEGO, "18T10:02", [2, 1], "Say this part more slowly."]);
  return [
    ...commentsOfPage(link),
    {
      ...kept,
      title: VIDEO_TITLE,
      closes: false,
      says: { kind: "same", chapter: kept.chapter, number: 1, link: `${link}?at=${kept.chapter}.1` },
    },
  ];
};
export const lostComment: OpenComment = { ...whichLimit, place: null };

const AFTER_VERSION_3: readonly Told[] = [
  ["c7d3e05b", DIEGO, "20T08:55", [1, 1], "Good start. After ten seconds I knew what the two columns are."],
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
    "The last sentence is the best one of the video. Keep it on the screen until the end.",
  ],
];
/** The open comments on version 3, in the order of the page: the one that lost its paragraph is first. */
export const comments: readonly OpenComment[] = [lostComment, ...AFTER_VERSION_3.map(inVideo)];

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
  ["6e17f4b2", DIEGO, "20T09:03", [2, 2], "This is the part that I want to show to my team."],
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
  ["dd7081e4", DIEGO, "20T09:09", [3, 2], "“Leave first and wait for answers later” is very clear."],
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
/** Twenty open comments. */
export const manyComments: readonly OpenComment[] = [
  lostComment,
  ...[...AFTER_VERSION_3, ...MORE].toSorted((one, other) => at(one) - at(other)).map(inVideo),
];
/** A comment of a person with a long email, and one of two paragraphs from their agent. */
export const longEmail: readonly OpenComment[] = [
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

/** Ten comments of a draft, on three videos: the draft closes eight of them. */
export const tenOfDraft = (link: string): readonly DraftComment[] => {
  return [...AFTER_VERSION_3, ...MORE].slice(0, 10).map((told, index): DraftComment => {
    const comment = commentOf(told);
    const closes = index < 8;
    const video = closes ? Math.floor(index / 3) : index - 7;
    const title = [VIDEO_TITLE, "What Is a Bond?", "How a Central Bank Sets a Rate"][video] ?? "";
    const place = {
      chapter: comment.chapter,
      number: told[3][1],
      link: `${link}?at=${comment.chapter}.${String(told[3][1])}`,
    };
    const says: DraftSays =
      index % 3 === 2
        ? { kind: "gone" }
        : index % 3 === 1 || !closes
          ? { kind: "changed", text: `Now, slowly: ${comment.paragraph}`, ...place }
          : { kind: "same", ...place };
    return { ...comment, video: `video-${String(video)}`, title, closes, says };
  });
};

/** The closed comments `items`, of a list of `count`: its first page. */
const closedList = (items: readonly ClosedComment[], count: number): ClosedComments => ({
  count,
  page: { items, total: count, start: 0, size: 50, previousCursor: null, nextCursor: count > 50 ? "50" : null },
});

/** The closed comments on the video: a person closed one, and version 2 fixed two. The video does not say the paragraph of
 * the last one any more. */
const CLOSED: readonly ClosedComment[] = [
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
    answer: { kind: "version", number: 2 },
    closed: "2026-12-17T10:00:00.000Z",
  },
  {
    ...commentOf(["40be95c7", BEN, "16T09:48", [1, 3], "Is this true for each bank?"]),
    paragraph: "Each bank has the same two columns.",
    place: null,
    answer: { kind: "version", number: 2 },
    closed: "2026-12-17T10:00:00.000Z",
  },
];
export const closedOfVideo: ClosedComments = closedList(CLOSED, CLOSED.length);
export const manyClosed: ClosedComments = closedList(
  Array.from({ length: 50 }, (_, index) => CLOSED[index % CLOSED.length])
    .filter((one) => one != null)
    .map((one, index) => ({ ...one, id: `${String(index).padStart(8, "0")}${one.id.slice(8)}` })),
  120,
);

/** The closed comments on a video that Ana deleted. */
export const closedOfDeleted: ClosedComments = closedList(
  [
    {
      ...commentOf(["b3905d1f", CLARA, "15T08:20", [1, 1], "The bread is too small on my phone."]),
      video: "what-is-inflation",
      chapter: "the-price-of-bread",
      paragraph: "In nineteen ninety, the same bread cost less than half of that.",
      place: null,
      answer: { kind: "person", person: ANA, text: "The bread now has the full height of the video." },
      closed: "2026-12-16T09:00:00.000Z",
    },
  ],
  1,
);
