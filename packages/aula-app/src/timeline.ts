// The pure parts of the player: times and the seek bar.

import type { Place, TimelineChapter } from "@beff/aula-project";

/** `m:ss` of `seconds`. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

/** The chapter playing at video second `t`. */
export function chapterAt(chapters: readonly TimelineChapter[], t: number): number {
  return Math.max(
    0,
    chapters.findLastIndex((chapter) => chapter.start <= t),
  );
}

/** The place of video second `t` on `chapters`: its chapter and the seconds from its start. */
export function placeAt(chapters: readonly TimelineChapter[], t: number): Place {
  const chapter = chapterAt(chapters, t);
  return { chapter, seconds: Math.max(0, t - (chapters[chapter]?.start ?? 0)) };
}

/** The played part of a seek bar `pixels` wide at `share` (0 to 1), in whole pixels. */
export function barStep(share: number, pixels: number): number {
  return Math.round(Math.min(Math.max(share, 0), 1) * pixels);
}

/** A part of the video, from video second `start` to `end`. */
export interface Span {
  start: number;
  end: number;
}

/** What the ready rule reads of a drawn chapter: its audio (undefined while the stems of the music
 * load), its sample rate, and its cues (start and length in samples, and whether they have sound). */
export interface ReadyChapter {
  sound: unknown;
  rate: number;
  cues: readonly { at: number; length: number; spoken: boolean }[];
}

/** The ready parts of the video: each part plays at once after a seek into it. A part is ready when
 * its chapter is drawn and has audio, and it is not in a cue with no sound. Silence between cues
 * counts. `loaded` has each drawn chapter by index (undefined: not drawn, or dropped by the build).
 * With `none` (a pick of a voice that the build does not have yet), no part is ready. The parts are
 * in order. Two parts touch only at a cue with no sound and no length: a start before it waits. */
export function readyParts(
  chapters: readonly TimelineChapter[],
  loaded: readonly (ReadyChapter | undefined)[],
  duration: number,
  none = false,
): Span[] {
  const parts: Span[] = [];
  if (none) return parts;
  /** The start of the part that is open, or null. */
  let open: number | null = null;
  const close = (at: number): void => {
    if (open !== null && at > open) parts.push({ start: open, end: at });
    open = null;
  };
  for (const [index, chapter] of chapters.entries()) {
    const ready = loaded[index];
    if (!ready?.sound) {
      close(chapter.start);
      continue;
    }
    open ??= chapter.start;
    for (const cue of ready.cues) {
      if (cue.spoken) continue;
      const start = chapter.start + cue.at / ready.rate;
      const end = chapter.start + (cue.at + cue.length) / ready.rate;
      if (start < open) {
        open = Math.max(open, end);
        continue;
      }
      // A cue with no length ends a part too: the part after it starts at the same second.
      if (start > open) parts.push({ start: open, end: start });
      open = end;
    }
  }
  close(duration);
  return parts;
}

/** Where the ready part from video second `from` ends: the end of the ready part that has it, or
 * `from` when it is not in a ready part. */
export function readyEnd(parts: readonly Span[], from: number): number {
  return parts.find((part) => part.start <= from && from < part.end)?.end ?? from;
}

/** The part that the build makes next for a playback from video second `from`: from the end of the
 * ready part there (or from the start of the part that is not ready around `from`) to the next
 * ready part, in one chapter. Null when the rest of the video is ready. */
export function makingAt(
  chapters: readonly TimelineChapter[],
  parts: readonly Span[],
  duration: number,
  from: number,
): Span | null {
  const at = readyEnd(parts, from);
  if (at >= duration) return null;
  const chapter = chapterAt(chapters, at);
  const chapterStart = chapters[chapter]?.start ?? 0;
  const chapterEnd = chapters[chapter + 1]?.start ?? duration;
  const before = parts.findLast((part) => part.end <= at)?.end ?? 0;
  const after = parts.find((part) => part.start > at)?.start ?? duration;
  return { start: Math.max(before, chapterStart), end: Math.min(after, chapterEnd) };
}
