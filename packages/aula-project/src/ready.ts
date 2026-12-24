// The ready rule of the player and of the build (#1033): the parts of the video that play at once.
// The seek bar shows them, the player starts on them, and the build fills the window of seconds
// after the position until they reach far enough. One rule, so the bar never says "ready" where the
// build or the player waits.

import type { PlayedVideo } from "./video-types.ts";

/** A part of the video, from video second `start` to `end`. */
export interface Span {
  start: number;
  end: number;
}

/** What the ready rule reads of a drawn chapter: its audio (undefined while the stems of the music
 * load), and whether each of its cues has sound. */
export interface ReadyChapter {
  sound: unknown;
  cues: readonly { spoken: boolean }[];
}

/** What the ready rule reads of the video timeline: the end of the video, and the start of each
 * chapter and the start and the end of each of its cues. */
type ReadyVideo = Pick<PlayedVideo, "end"> & {
  chapters: readonly Pick<PlayedVideo["chapters"][number], "start" | "cues">[];
};

/** The ready parts of the video: each part plays at once after a seek into it. A part is ready when
 * its chapter is drawn and has audio, and it is not in a cue with no sound. Silence between cues
 * counts. `loaded` has each drawn chapter by index (undefined: not drawn, or dropped by the build).
 * With `none` (a pick of a voice that the build does not have yet), no part is ready. The parts are
 * in order. Two parts touch only at a cue with no sound and no length: a start before it waits. */
export function readyParts(
  video: ReadyVideo,
  loaded: readonly (ReadyChapter | undefined | null)[],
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
  for (const [index, chapter] of video.chapters.entries()) {
    const ready = loaded[index];
    if (!ready?.sound) {
      close(chapter.start.seconds);
      continue;
    }
    open ??= chapter.start.seconds;
    for (const [i, cue] of ready.cues.entries()) {
      const place = chapter.cues[i];
      if (cue.spoken || !place) continue;
      const start = place.start.seconds;
      const end = place.end.seconds;
      if (start < open) {
        open = Math.max(open, end);
        continue;
      }
      // A cue with no length ends a part too: the part after it starts at the same second.
      if (start > open) parts.push({ start: open, end: start });
      open = end;
    }
  }
  close(video.end.seconds);
  return parts;
}

/** The parts of the video that are both in `parts` and in the sound of `pieces` (a prebuilt voice). The pieces are in
 * order. */
export function soundParts(parts: readonly Span[], pieces: readonly { part: Span }[]): Span[] {
  const spans: Span[] = [];
  for (const { part } of pieces) {
    const last = spans.at(-1);
    if (last?.end === part.start) last.end = part.end;
    else spans.push({ ...part });
  }
  return parts.flatMap((one) =>
    spans
      .map(({ start, end }) => ({ start: Math.max(start, one.start), end: Math.min(end, one.end) }))
      .filter(({ start, end }) => start < end),
  );
}

/** Where the ready part from video second `from` ends: the end of the ready part that has it, or
 * `from` when it is not in a ready part. */
export function readyEnd(parts: readonly Span[], from: number): number {
  return parts.find((part) => part.start <= from && from < part.end)?.end ?? from;
}
