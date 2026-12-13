// The ready rule of the player and of the build (#1033): the parts of the video that play at once.
// The seek bar shows them, the player starts on them, and the build fills the window of seconds
// after the position until they reach far enough. One rule, so the bar never says "ready" where the
// build or the player waits.

import type { TimelineChapter } from "./video-types.ts";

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
  loaded: readonly (ReadyChapter | undefined | null)[],
  duration: number,
  none: boolean,
): Span[] {
  const parts: Span[] = [];
  if (none) return parts;
  /** The start of the part that is open, or null. */
  let open: number | null | undefined = null;
  const close = (at: number): void => {
    if (open != null && at > open) parts.push({ start: open, end: at });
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
