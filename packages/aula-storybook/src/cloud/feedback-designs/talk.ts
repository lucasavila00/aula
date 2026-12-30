// The content of the two designs of the row of a comment and of an issue: what the lists of the web app have, with long texts.
import { PARAGRAPHS } from "../../happy-path/paragraphs.ts";
import { ANA, BEN, CLARA, DIEGO, VIDEO_TITLE } from "../../happy-path/team.ts";

/** A part of a sentence. `changed`: the other one does not have it. */
export interface Span {
  readonly text: string;
  readonly changed: boolean;
}

export type Said =
  | { readonly kind: "same"; readonly text: string }
  | {
      readonly kind: "changed";
      readonly before: readonly Span[];
      readonly after: readonly Span[];
      /** "Revision 1" and "Revision 3", or "Published" and "Draft". */
      readonly from: string;
      readonly to: string;
    }
  | { readonly kind: "gone"; readonly text: string; readonly since: string };

export interface Place {
  /** Null: the list is below the video. */
  readonly title?: string | null | undefined;
  readonly project?: string | null | undefined;
  readonly seconds?: number | null | undefined;
  readonly said?: Said | null | undefined;
}

export interface Words {
  readonly person: string;
  readonly agent?: boolean | null | undefined;
  readonly day: string;
  readonly text: string;
}

export type Event =
  | { readonly kind: "closed"; readonly revision?: number | null | undefined }
  | { readonly kind: "opened" }
  | { readonly kind: "published"; readonly version: number; readonly draft: string; readonly day: string };

export interface Answer {
  readonly words?: Words | null | undefined;
  readonly event?: Event | null | undefined;
}

export interface Talk extends Words {
  readonly id: string;
  readonly what: "comment" | "issue";
  readonly open: boolean;
  readonly revision?: number | null | undefined;
  /** Null: it is on the whole draft, or below the video at the time of the row. */
  readonly place?: Place | null | undefined;
  /** The draft that closes it when it is published. */
  readonly draft?: string | null | undefined;
  readonly answers: readonly Answer[];
}

const sentence = (chapter: number, number: number): string =>
  PARAGRAPHS.find((one) => one.chapterNumber === chapter && one.number === number)?.text ?? "";
const limit =
  "These deposit networks split one large balance into pieces at many banks, each under that bank's own limit. The money spreads out, and ";
const changedLimit = (from: string, to: string): Said => ({
  kind: "changed",
  from,
  to,
  before: [
    { text: limit, changed: false },
    { text: "the limit stays the same", changed: true },
    { text: ".", changed: false },
  ],
  after: [
    { text: limit, changed: false },
    { text: "no bank's limit rises", changed: true },
    { text: ".", changed: false },
  ],
});

export const comments: readonly Talk[] = [
  {
    id: "1",
    what: "comment",
    open: true,
    person: CLARA,
    day: "19 Dec",
    revision: 3,
    text: "The last text of the chapter stays on the screen for less than a second. I could not read it.",
    place: { title: VIDEO_TITLE, seconds: 259, said: { kind: "same", text: sentence(3, 5) } },
    answers: [],
  },
  {
    id: "2",
    what: "comment",
    open: false,
    person: BEN,
    day: "19 Dec",
    revision: 1,
    text: "“The limit stays the same” does not say which limit.",
    place: { title: VIDEO_TITLE, seconds: 247, said: changedLimit("Revision 1", "Revision 3") },
    answers: [
      {
        words: { person: ANA, agent: true, day: "19 Dec", text: "The sentence now names the limit of the account." },
        event: { kind: "closed", revision: 2 },
      },
      {
        words: {
          person: BEN,
          day: "19 Dec",
          text: "It is better, but people now ask what the limit of an account is.",
        },
        event: { kind: "opened" },
      },
      {
        words: { person: ANA, agent: true, day: "19 Dec", text: "The sentence now says “no bank's limit rises”." },
        event: { kind: "closed", revision: 3 },
      },
    ],
  },
  {
    id: "3",
    what: "comment",
    open: true,
    person: BEN,
    day: "19 Dec",
    revision: 1,
    text: "How much money was above the line at Silicon Valley Bank? One number would help.",
    place: {
      title: VIDEO_TITLE,
      said: {
        kind: "gone",
        text: "At Silicon Valley Bank, most of the money was above the line.",
        since: "Revision 3",
      },
    },
    answers: [
      {
        words: {
          person: ANA,
          agent: true,
          day: "19 Dec",
          text: "The sources of the video do not have this number, so I did not add it. Do you have a source that I can use?",
        },
      },
    ],
  },
  {
    id: "4",
    what: "comment",
    open: true,
    person: "maximiliana.featherstonehaugh-cholmondeley@international-training.acme.test",
    day: "18 Dec",
    revision: 1,
    text: "The music is too loud in all the videos.\n\nCan we have it at half the level? I watched the videos on the train with headphones, and in three of them I had to go back to hear the first sentence of a chapter.",
    answers: [],
  },
];

export const issues: readonly Talk[] = [
  {
    id: "5",
    what: "issue",
    open: false,
    person: DIEGO,
    day: "18 Dec",
    text: "“The limit” is not clear here. Say that no bank gets a higher limit.",
    place: {
      project: "Explainer videos",
      title: VIDEO_TITLE,
      seconds: 247,
      said: { kind: "same", text: `${limit}no bank's limit rises.` },
    },
    answers: [
      {
        event: { kind: "published", version: 3, draft: "Explain the money above the insured line", day: "19 Dec" },
      },
    ],
  },
  {
    id: "6",
    what: "issue",
    open: true,
    person: CLARA,
    agent: true,
    day: "18 Dec",
    text: "Which limit stays the same?",
    place: { title: VIDEO_TITLE, seconds: 247, said: changedLimit("Published", "Draft") },
    draft: "Explain the money above the insured line",
    answers: [],
  },
];

/** The rows of a list below a video, by sentence. */
export const chapters: readonly {
  readonly heading: string;
  readonly sentences: readonly { readonly time: string | null | undefined; readonly talks: readonly Talk[] }[];
}[] = [
  {
    heading: "Not in revision 3",
    sentences: [
      {
        time: null,
        talks: comments
          .filter(({ id }) => id === "3")
          .map((talk) => ({ ...talk, id: "7", place: { said: talk.place?.said }, answers: [] })),
      },
    ],
  },
  {
    heading: "Chapter 1 · Two Sides of a Bank",
    sentences: [
      {
        time: "0:52",
        talks: [
          {
            id: "8",
            what: "comment",
            open: true,
            person: CLARA,
            day: "20 Dec",
            revision: 3,
            text: "Too fast.",
            answers: [],
          },
          {
            id: "9",
            what: "comment",
            open: true,
            person: BEN,
            day: "21 Dec",
            revision: 3,
            text: "I also think that this part is too fast. The hole appears, the new deposits come in, and then the next chapter starts.",
            answers: [
              {
                words: {
                  person: ANA,
                  day: "21 Dec",
                  text: "I will wait two seconds after “The hole stays the same size.”",
                },
              },
            ],
          },
        ],
      },
    ],
  },
  {
    heading: "Chapter 3 · Insured up to a line",
    sentences: [
      {
        time: "4:07",
        talks: comments
          .filter(({ id }) => id === "2")
          .map((talk) => ({
            ...talk,
            id: "10",
            open: true,
            place: { said: talk.place?.said },
            answers: talk.answers.slice(0, 2),
          })),
      },
    ],
  },
];
