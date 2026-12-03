// The pure parts of the player: times and the seek bar.

import type { TimelineChapter } from "@beff/aula-project";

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

/** The seek bar's background: the played part, then the rest. */
export function bar(now: number, duration: number): string {
  const share = `${String(duration ? (100 * now) / duration : 0)}%`;
  return `linear-gradient(to right, #fff ${share}, #ffffff26 ${share})`;
}
