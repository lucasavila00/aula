// The pure parts of the player: times, the seek bar and the WAV samples.

import type { Chapter } from "@beff/lonim-cli/src/web/types.ts";

/** `m:ss` of `seconds`. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

/** The chapter playing at video second `t`. */
export function chapterAt(chapters: readonly Chapter[], t: number): number {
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

/** The samples of one of the build's WAV files (16-bit mono PCM, 44-byte header). */
export function samples(bytes: ArrayBuffer): { samples: Float32Array<ArrayBuffer>; rate: number } {
  const view = new DataView(bytes);
  const out = new Float32Array(Math.max(1, (bytes.byteLength - 44) >> 1));
  for (let n = 0; 46 + 2 * n <= bytes.byteLength; n++) out[n] = view.getInt16(44 + 2 * n, true) / 32768;
  return { samples: out, rate: view.getUint32(24, true) };
}
