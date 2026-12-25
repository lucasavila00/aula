// The text of a time in a video, on the pages and in the card of a chat.
import type { VideoParagraph } from "./generated/contract.ts";

/** A second as m:ss. */
export const clockOf = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};

/** The start of `paragraph` with the voice `narrator`, as m:ss. Null: the page does not know the time (ADR 57). */
export const startOf = (
  { starts }: Pick<VideoParagraph, "starts">,
  narrator: string | null | undefined,
): string | null | undefined => {
  const seconds = narrator == null ? null : starts[narrator];
  return seconds == null ? null : clockOf(seconds);
};

/** Where `paragraph` is, for a person: its time with the voice `narrator`, or its chapter when the page does not
 * know the time. */
export const placeOf = (
  paragraph: Pick<VideoParagraph, "starts" | "chapterNumber">,
  narrator: string | null | undefined,
): string => startOf(paragraph, narrator) ?? `Ch. ${String(paragraph.chapterNumber)}`;
