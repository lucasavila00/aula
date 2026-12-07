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
