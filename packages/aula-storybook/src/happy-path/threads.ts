// The threads of the draft of the happy path: Ben and Clara review the draft on 19 December, and the agent of Ana
// answers and pushes two more commits.
import type { Message, Thread, ThreadChange } from "../../../aula-cloud-client/src/generated/contract.ts";
import { ANA, BEN, CLARA, FIRST_COMMIT, HEAD, SECOND_COMMIT } from "./team.ts";

/** The newest revision of the draft at `time`. */
const newestAt = (time: string): Pick<Message, "revision" | "commit"> => {
  if (time < "11:36") return { revision: 1, commit: FIRST_COMMIT };
  return time < "14:05" ? { revision: 2, commit: SECOND_COMMIT } : { revision: 3, commit: HEAD };
};
const written = (person: string, time: string, text: string, did?: ThreadChange | null | undefined): Message => ({
  person,
  platform: "web",
  time: `2026-12-19T${time}:00.000Z`,
  text,
  ...newestAt(time),
  did,
});
/** A message of the agent of Ana. */
const answered = (time: string, text: string, did?: ThreadChange | null | undefined): Message => ({
  ...written(ANA, time, text, did),
  platform: "mcp",
});
const threadOf = (id: string, messages: readonly Message[]): Thread => ({
  id: `${id}-0f52-4b7e-9c1a-8d36e2a7f045`,
  open: messages.findLast(({ did }) => did != null)?.did === "open",
  archived: false,
  messages,
});

const whichLimit = threadOf("6a20e9b4", [
  written(
    CLARA,
    "10:31",
    "“The limit stays the same” does not say which limit. I wrote this about the published video too.",
    "open",
  ),
  answered("11:38", "The sentence now says “no bank's limit rises”.", "close"),
]);
const tooEarly = threadOf("b3f8175c", [
  written(
    BEN,
    "10:44",
    "The new sentence starts while the picture still moves. I did not hear it the first time.",
    "open",
  ),
  answered("11:40", "I added a pause of one second before the sentence.", "close"),
  written(BEN, "13:20", "It is better, but the red part and the sentence still come at the same time.", "open"),
  answered("14:07", "The sentence now starts after the red part stops.", "close"),
]);
const howMuch = [
  written(BEN, "10:52", "How much money was above the line at Silicon Valley Bank? One number would help.", "open"),
  answered(
    "14:09",
    "The sources of the video do not have this number, so I did not add it. Do you have a source that I can use?",
  ),
];
const hardWord = threadOf("0c97d4e1", [
  written(CLARA, "11:05", "Is “uninsured” too hard for people who are new to this?", "open"),
  written(CLARA, "11:20", "I showed the video to two colleagues, and they understood the word.", "close"),
]);
const shortText = [
  written(
    CLARA,
    "14:21",
    "The last text of the chapter stays on the screen for less than a second. I could not read it.",
    "open",
  ),
];

/** The review at 14:30: two of the five threads are open. */
export const review: readonly Thread[] = [
  whichLimit,
  tooEarly,
  threadOf("e15c60a7", howMuch),
  hardWord,
  threadOf("49d2fb83", shortText),
];
/** The review at 15:00: each thread is closed, and Ana can publish. The agent took one thread back. */
export const finishedReview: readonly Thread[] = [
  whichLimit,
  tooEarly,
  threadOf("e15c60a7", [...howMuch, written(BEN, "14:41", "I have no source. Leave the number out.", "close")]),
  hardWord,
  {
    ...threadOf("f7083a2d", [answered("14:12", "Check the dates in the last chapter.", "open")]),
    open: false,
    archived: true,
  },
  threadOf("49d2fb83", [
    ...shortText,
    written(CLARA, "14:55", "I had the page of an older commit open. In the new one I can read the text.", "close"),
  ]),
];
