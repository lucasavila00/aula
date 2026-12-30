// The comments on the draft of the happy path: Ben and Clara review the draft on 19 December, and the agent of Ana
// answers and pushes two more commits. `link` is the page of the video of the draft.
import type {
  Comment,
  CommentAnswer,
  CommentChange,
  CommentPlace,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import { paragraphOf } from "./issues.ts";
import { NARRATOR } from "./paragraphs.ts";
import { spansOf } from "./spans.ts";
import { ANA, BEN, CLARA, VIDEO, VIDEO_TITLE } from "./team.ts";

/** The newest revision of the draft at `time`. */
const newestAt = (time: string): number => (time < "11:36" ? 1 : time < "14:05" ? 2 : 3);
const written = (
  person: string,
  time: string,
  text: string,
  did?: CommentChange | null | undefined,
): CommentAnswer => ({
  person,
  platform: "web",
  time: `2026-12-19T${time}:00.000Z`,
  text,
  did,
  revision: null,
});
/** An answer of the agent of Ana. It closes a comment with the newest revision. */
const answered = (time: string, text: string, did?: CommentChange | null | undefined): CommentAnswer => ({
  ...written(ANA, time, text, did),
  platform: "mcp",
  revision: did === "close" ? newestAt(time) : null,
});

type Told = readonly [
  id: string,
  person: string,
  time: string,
  /** The sentence in the revision that the person watched. Null: the comment is on the whole draft. */
  place: CommentPlace | null | undefined,
  text: string,
];
const commentOf = ([id, person, time, place, text]: Told, answers: readonly CommentAnswer[]): Comment => ({
  id: `${id}-0f52-4b7e-9c1a-8d36e2a7f045`,
  open: answers.findLast(({ did }) => did != null)?.did !== "close",
  text,
  person,
  platform: "web",
  time: `2026-12-19T${time}:00.000Z`,
  revision: newestAt(time),
  place,
  answers,
});

/** The sentence `number` of the chapter `chapterNumber`. `before`: what it was in the revision of the comment. */
function placeAt(
  link: string,
  chapterNumber: number,
  number: number,
  before?: string | null | undefined,
): CommentPlace {
  const { chapter, text, starts } = paragraphOf(chapterNumber, number);
  const at = { chapter, number, seconds: starts[NARRATOR], link: `${link}?at=${chapter}.${String(number)}` };
  return {
    linkId: VIDEO,
    title: VIDEO_TITLE,
    chapter,
    number,
    paragraph: before ?? text,
    says: {
      revision: 3,
      ...(before == null ? { kind: "same", ...at } : { kind: "changed", ...spansOf(before, text), ...at }),
    },
  };
}

const whichLimit = (link: string): Comment =>
  commentOf(
    [
      "6a20e9b4",
      CLARA,
      "10:31",
      placeAt(
        link,
        3,
        4,
        "These deposit networks split one large balance into pieces at many banks, each under that bank's own limit. The money spreads out, and the limit stays the same.",
      ),
      "“The limit stays the same” does not say which limit. I wrote this about the published video too.",
    ],
    [answered("11:38", "The sentence now says “no bank's limit rises”.", "close")],
  );
const tooEarly = (link: string): Comment =>
  commentOf(
    [
      "b3f8175c",
      BEN,
      "10:44",
      placeAt(link, 3, 1),
      "The new sentence starts while the picture still moves. I did not hear it the first time.",
    ],
    [
      answered("11:40", "I added a pause of one second before the sentence.", "close"),
      written(BEN, "13:20", "It is better, but the red part and the sentence still come at the same time.", "open"),
      answered("14:07", "The sentence now starts after the red part stops.", "close"),
    ],
  );
/** The sentence of this comment is not in the revision 3. */
const howMuch = (link: string, answers: readonly CommentAnswer[]): Comment =>
  commentOf(
    [
      "e15c60a7",
      BEN,
      "10:52",
      {
        ...placeAt(link, 3, 2),
        paragraph: "At Silicon Valley Bank, most of the money was above the line.",
        says: { revision: 3, kind: "gone" },
      },
      "How much money was above the line at Silicon Valley Bank? One number would help.",
    ],
    [
      answered(
        "14:09",
        "The sources of the video do not have this number, so I did not add it. Do you have a source that I can use?",
      ),
      ...answers,
    ],
  );
const hardWord = commentOf(
  ["0c97d4e1", CLARA, "11:05", null, "Is “uninsured” too hard for people who are new to this?"],
  [written(CLARA, "11:20", "I showed the video to two colleagues, and they understood the word.", "close")],
);
const shortText = (link: string, answers: readonly CommentAnswer[]): Comment =>
  commentOf(
    [
      "49d2fb83",
      CLARA,
      "14:21",
      placeAt(link, 3, 5),
      "The last text of the chapter stays on the screen for less than a second. I could not read it.",
    ],
    answers,
  );

/** The review at 14:30: two of the five comments are open. */
export const review = (link: string): readonly Comment[] => [
  whichLimit(link),
  tooEarly(link),
  howMuch(link, []),
  hardWord,
  shortText(link, []),
];
/** The review at 15:00: each comment is closed, and Ana can publish. */
export const finishedReview = (link: string): readonly Comment[] => [
  whichLimit(link),
  tooEarly(link),
  howMuch(link, [written(BEN, "14:41", "I have no source. Leave the number out.", "close")]),
  hardWord,
  shortText(link, [
    written(CLARA, "14:55", "I had the page of an older revision open. In the new one I can read the text.", "close"),
  ]),
];
