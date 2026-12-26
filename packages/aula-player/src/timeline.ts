// The pure parts of the player: times and the seek bar.

import type { Paragraph } from "aula-engine/contract";
import { readyEnd, type Span } from "./ready.ts";
import type { Place, TimelineChapter } from "./saved/state.ts";

/** `m:ss` of `seconds`. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

/** The chapter playing at video second `t`. */
export function chapterAt(chapters: readonly TimelineChapter[], t: number): number {
  // A loop, with no function for each call: the player asks some times for each picture.
  let at = chapters.length - 1;
  while (at > 0 && !((chapters[at]?.start ?? 0) <= t)) at -= 1;
  return Math.max(at, 0);
}

/** The place of video second `t` on `chapters`: its chapter and the seconds from its start. */
export function placeAt(chapters: readonly TimelineChapter[], t: number): Place {
  const chapter = chapterAt(chapters, t);
  return { chapter, seconds: Math.max(0, t - (chapters[chapter]?.start ?? 0)) };
}

/** The cues of a chapter: its heading, then one cue for each paragraph. So the number of a paragraph is
 * the index of its cue, and the title card has no paragraph. */
type SpokenChapters = readonly {
  readonly cues: readonly { readonly start: { readonly seconds: number } }[];
}[];

/** The last paragraph that starts at or before video second `t`. Before the first paragraph of the video,
 * it is the first one. Null: the video has no paragraph. */
export function paragraphAt(chapters: SpokenChapters, t: number): Paragraph | null | undefined {
  let last: Paragraph | null | undefined = null;
  for (const [chapter, { cues }] of chapters.entries()) {
    for (const [number, cue] of cues.entries()) {
      if (number === 0) continue;
      if (last != null && cue.start.seconds > t) return last;
      last = { chapterNumber: chapter, number };
    }
  }
  return last;
}

/** The start of a paragraph in video seconds. Null: the video has no such paragraph. */
export const paragraphStart = (
  chapters: SpokenChapters,
  { chapterNumber, number }: Paragraph,
): number | null | undefined => (number > 0 ? chapters[chapterNumber]?.cues[number]?.start.seconds : null);

/** The place where a video starts: a paragraph of a chapter, or the start of the chapter (`number` 0). */
export type Start = Paragraph;

/** `start` in video seconds: the start of its chapter when the chapter has no such paragraph. Null: the video
 * has no such chapter. */
export const startSecond = (
  chapters: readonly (SpokenChapters[number] & { readonly start: { readonly seconds: number } })[],
  start: Start,
): number | null | undefined => paragraphStart(chapters, start) ?? chapters[start.chapterNumber]?.start.seconds;

/** The played part of a seek bar `pixels` wide at `share` (0 to 1), in whole pixels. */
export function barStep(share: number, pixels: number): number {
  return Math.round(Math.min(Math.max(share, 0), 1) * pixels);
}

/** The part that comes next for a playback from video second `from`: from the end of the
 * ready part there (or from the start of the part that is not ready around `from`) to the next
 * ready part, in one chapter. Null when the rest of the video is ready. */
export function makingAt(
  chapters: readonly TimelineChapter[],
  parts: readonly Span[],
  duration: number,
  from: number,
): Span | null | undefined {
  const at = readyEnd(parts, from);
  if (at >= duration) return null;
  const chapter = chapterAt(chapters, at);
  const chapterStart = chapters[chapter]?.start ?? 0;
  const chapterEnd = chapters[chapter + 1]?.start ?? duration;
  const before = parts.findLast((part) => part.end <= at)?.end ?? 0;
  const after = parts.find((part) => part.start > at)?.start ?? duration;
  return { start: Math.max(before, chapterStart), end: Math.min(after, chapterEnd) };
}
