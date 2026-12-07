// The DIY capabilities of the aula tools: every effect (files, time, child processes, the
// renderer) is a service that `cli.ts` provides once and tests replace with plain fakes.

import type { Capability } from "@beff/diy";
import type { spawn } from "node:child_process";

import type { StemFile } from "@beff/aula-narration";
import type { AulaVoice } from "@beff/aula-narration/node";
import type { TileGroup } from "@beff/aula-project";

/** The file operations the tools use (@beff/aula-project defines them, so the core and the CLI
 * take the same capability). */
export type { FsCapability } from "@beff/aula-project/node";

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

/** One chapter job of the renderer: its Lottie file, the folder of its pictures, and the picture
 * folders in it (`pictureGroups` of @beff/aula-project). */
export interface Pictures {
  lottie: string;
  out: string;
  groups: readonly TileGroup[];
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
   * `<out>/<folder>/<name>.png` at the frame of each tile of each group, and the contact sheets
   * `sheet-NN.png` of each folder. Returns the sheet paths. */
  pictures(job: Pictures): Promise<string[]>;
  /** Writes the frames of one chapter as an H.264 MP4 file with no audio, at 1280×720 and 60 fps
   * (`ffmpeg`). The player draws the Lottie file between its frames. */
  clip(job: Clip): Promise<void>;
}
export type RenderCapability = Capability<"render", RenderLike>;

/** The narrator: aula-voice on WebAssembly (src/aula-voice.ts). */
export type NarratorCapability = Capability<"narrator", AulaVoice>;

/** The samples of stem files of the pinned music library (src/aula-voice.ts): from the model
 * cache. The first call downloads each file and checks its SHA-256. */
export type MusicCapability = Capability<"music", (files: readonly StemFile[]) => Promise<Int16Array[]>>;
/** The bytes of stem files of the music library, checked against their SHA-256: `aula web` and
 * `aula site` give them to the page. */
export type MusicFilesCapability = Capability<"musicFiles", (files: readonly StemFile[]) => Promise<Uint8Array[]>>;

/** aula-voice's weight file (src/aula-voice.ts): from the model cache. The first call downloads
 * the raw model, checks it and makes the file. `aula web` serves it to the page. */
export type WeightsCapability = Capability<"weights", () => Promise<Uint8Array>>;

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
