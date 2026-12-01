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

/** The renderer (crates/aula-render, a WebAssembly component): Lottie to MP4, contact sheets. */
export interface RenderLike {
  /** Renders Lottie frames `[from, to)` into an H.264 MP4 at `fps`. */
  video(lottiePath: string, out: string, fps: number, range: readonly [number, number]): Promise<void>;
  /** Writes `sheet-NN.jpg` files that tile `paths` with their names into `folder`; their paths. */
  sheets(paths: readonly string[], folder: string, cols: number, rows: number): Promise<string[]>;
}
export type RenderCapability = Capability<"render", RenderLike>;

/** Kokoro v1.0 with the `bf_emma` voice (src/kokoro.ts): speaks `text` at `speed` (1 is
 * normal), loading the model on the first text. */
export interface KokoroLike {
  speak(text: string, speed: number): Promise<Speech>;
  /** Where the model runs, as `aula render` prints it. */
  backend: string;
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
