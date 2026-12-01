// The DIY capabilities of the aula tools: every effect (files, time, child processes, the
// renderer, the locks) is a service that `cli.ts` provides once and tests replace
// with plain fakes.

import type { Capability } from "@beff/diy";
import type { spawn } from "node:child_process";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";

import type { Speech } from "@beff/aula-narration";

/** The file operations the tools use: a subset of `node:fs/promises`, and `existsSync`, which
 * never throws. */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat"
> & {
  existsSync: typeof existsSync;
};
export type FsCapability = Capability<"fs", FsLike>;

/** Time: `now()` in milliseconds (monotonic), `timeout(seconds)` an AbortSignal that fires then. */
interface ClockLike {
  now(): number;
  timeout(seconds: number): AbortSignal;
}
export type ClockCapability = Capability<"clock", ClockLike>;

/** Watches the files of `folder` (`node:fs` `watch`): calls `changed` each time a file changes. */
type WatchLike = (folder: string, changed: () => void) => { close(): void };
export type WatchCapability = Capability<"watch", WatchLike>;

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;

/** Releases a lock; idempotent. */
export type Release = () => Promise<void>;

/** The process locks: the host-wide heavy lock (waits; shared inside the process). */
export interface LocksLike {
  heavy(): Promise<Release>;
}
export type LocksCapability = Capability<"locks", LocksLike>;

/** One chapter job of the renderer: its Lottie file, the folder of its pictures, the Lottie
 * frames `[from, to)` of its motion stills, and its move stills by name. */
export interface Pictures {
  lottie: string;
  out: string;
  window: readonly [number, number];
  stills: readonly { name: string; frame: number }[];
}

/** One chapter video of `aula export`: its Lottie file, the MP4 file to write, the second of the
 * chapter of its first frame, and its number of frames. */
export interface Clip {
  lottie: string;
  out: string;
  from: number;
  frames: number;
}

/** The renderer (crates/aula-render, a WebAssembly component): Lottie frames as PNG files, or as
 * a video. */
export interface RenderLike {
  /** Writes the review pictures of one chapter from its Lottie file, which it reads one time:
   * `<out>/stills/<name>.png` at the frame of each still, `<out>/motion/t<s>s.png` each half second
   * of the window, and the contact sheets `sheet-NN.png` of both folders. Returns the sheet paths. */
  pictures(job: Pictures): Promise<string[]>;
  /** Writes the frames of one chapter as an H.264 MP4 file with no audio, at 1280×720 and 30 fps
   * (`ffmpeg`). The player draws the Lottie file between its frames. */
  clip(job: Clip): Promise<void>;
}
export type RenderCapability = Capability<"render", RenderLike>;

/** Kokoro v1.0 with the `bf_emma` voice (src/kokoro.ts): speaks `text` at `speed` (1 is
 * normal), loading the model on the first text. */
export interface KokoroLike {
  speak(text: string, speed: number): Promise<Speech>;
}
export type KokoroCapability = Capability<"kokoro", KokoroLike>;

/** Output lines: `out` and `write` to stdout, `err` to stderr. */
interface LogLike {
  out(line: string): void;
  write(text: string): void;
  err(line: string): void;
}
export type LogCapability = Capability<"log", LogLike>;

/** The process environment that child processes inherit, the system's temporary folder (the
 * work files of one command), and how many jobs run at once (the available parallelism). */
interface EnvLike {
  variables: Readonly<Record<string, string | undefined>>;
  temp: string;
  parallelism: number;
}
export type EnvCapability = Capability<"env", EnvLike>;
