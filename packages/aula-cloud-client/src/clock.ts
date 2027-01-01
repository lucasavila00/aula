// The text of a time in a video, on the pages and in the card of a chat.
import { clockOf } from "aula-ui/clock";
import { fill } from "aula-ui/ui-catalog";

import type { VideoParagraph } from "./generated/contract.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The start of `paragraph` with the voice `narrator`, as m:ss. Null: the page does not know the time (ADR 57). */
export const startOf = (
  { starts }: Pick<VideoParagraph, "starts">,
  narrator: string | null | undefined,
): string | null | undefined => {
  const seconds = narrator == null ? null : starts[narrator];
  return seconds == null ? null : clockOf(seconds);
};

/** The chapter `number`, for a person: "Chapter 2", or "Intro" for 0. */
export const chapterName = ({ videoList }: CloudStrings, number: number): string =>
  number === 0 ? videoList.intro : fill(videoList.chapter, { number });

/** Where `paragraph` is, for a person: its time with the voice `narrator`, or its chapter when the page does not
 * know the time. */
export const placeOf = (
  strings: CloudStrings,
  paragraph: Pick<VideoParagraph, "starts" | "chapterNumber">,
  narrator: string | null | undefined,
): string => startOf(paragraph, narrator) ?? chapterName(strings, paragraph.chapterNumber);
