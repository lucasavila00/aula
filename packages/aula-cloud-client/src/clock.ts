// The text of a time in a video, on the pages and in the card of a chat.
import type { VideoSentence } from "./generated/contract.ts";

/** A second as m:ss. */
export const clockOf = (seconds: number | null | undefined): string => {
  if (seconds == null) return "";
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};

/** The start of `sentence` with the voice `narrator`, as m:ss. Null: the page does not know the time (ADR 57). */
export const startOf = (
  { starts }: Pick<VideoSentence, "starts">,
  narrator: string | null | undefined,
): string | null | undefined => {
  const seconds = narrator == null ? null : starts[narrator];
  return seconds == null ? null : clockOf(seconds);
};

/** Where `sentence` is, for a person: its time with the voice `narrator`, or its chapter when the page does not
 * know the time. */
export const placeOf = (
  sentence: Pick<VideoSentence, "starts" | "chapterNumber">,
  narrator: string | null | undefined,
): string => startOf(sentence, narrator) ?? `Ch. ${String(sentence.chapterNumber)}`;
