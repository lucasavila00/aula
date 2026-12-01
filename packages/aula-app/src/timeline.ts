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

/** The seek bar's background: played, then the ready spans lighter than the rest. */
export function bar(now: number, duration: number, ready: readonly (readonly [number, number])[]): string {
  const share = (seconds: number): string => `${String(duration ? (100 * seconds) / duration : 0)}%`;
  const rest = "#ffffff26";
  const stops = ready.flatMap(([from, to]) => [
    `${rest} ${share(from)}`,
    `#ffffff70 ${share(from)} ${share(to)}`,
    `${rest} ${share(to)}`,
  ]);
  return (
    `linear-gradient(to right, #fff ${share(now)}, transparent ${share(now)}), ` +
    `linear-gradient(to right, ${[`${rest} 0%`, ...stops, `${rest} 100%`].join(", ")})`
  );
}
