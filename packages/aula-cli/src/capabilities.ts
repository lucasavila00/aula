// The DIY capabilities of the aula tools: every effect (files, time, child processes) is a
// service that `cli.ts` provides once and tests replace with plain fakes.

import type { Capabilities, Capability } from "@beff/diy";
import type { spawn } from "node:child_process";
import type { Writable } from "node:stream";
import type { Worker, WorkerOptions } from "node:worker_threads";

import type { PinnedFile, Narrators } from "aula-voice";
import type { StemFile } from "aula-music";
import type { CueTimes, FsCapability } from "aula-voice/node";
import type { PicturePage, SourceMaps } from "aula-video";
import type { Overlay } from "aula-engine";

/** Time: `now()` in milliseconds (monotonic), `timeout(seconds)` an AbortSignal that fires then,
 * `pause()` a promise that settles after the event loop ran (`setImmediate`): the long work of the
 * main thread pauses so that the worker pool can answer its workers. */
interface ClockLike {
  now(): number;
  timeout(seconds: number): AbortSignal;
  pause: () => Promise<void>;
}
export type ClockCapability = Capability<"clock", ClockLike>;

/** Watches the files of `folder` (`node:fs` `watch`): calls `changed` with the path of the file each
 * time a file changes, or with `folder` when the change has no file name. */
type WatchLike = (folder: string, changed: (path: string) => void) => { close(): void };
export type WatchCapability = Capability<"watch", WatchLike>;

/** The source maps of the bundles that `aula web` and `aula site` import (`sourceMaps` of
 * aula-video): the frames of an error in a bundle name the files of the root. */
export type SourceMapsCapability = Capability<"sourceMaps", SourceMaps>;

/** Imports a module of the user's root (`import(url)`), with the module hooks of the CLI
 * (`load-user.ts`). */
export type LoadUserModuleCapability = Capability<"loadUserModule", (url: string) => Promise<unknown>>;

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;
/** Starts a worker thread (`new Worker`): the Node transport of the worker pool. */
export type ThreadCapability = Capability<"thread", (entry: URL, options: WorkerOptions) => Worker>;
/** The free memory of the machine now, in bytes (`os.freemem`): the pool reads it before it starts
 * workers (#1221). */
export type FreeMemoryCapability = Capability<"freeMemory", () => number>;
/** Calls `then` after `seconds` (`setTimeout`), unless it is disposed first: the ticks of the pool's
 * wait for memory (#1221). */
export type TimerCapability = Capability<"timer", (seconds: number, then: () => void) => Disposable>;

/** One job of the renderer: one contact sheet of a chapter (`picturePages` of aula-video),
 * with its scene file and the folder of the pictures of the chapter. */
export interface Pictures {
  scene: string;
  out: string;
  page: PicturePage;
  /** Draw the dashed guide of the safe area on each still (the default of `preview`). */
  guides: boolean;
  /** The height of the notice band of the video, in frame units: 0 for a video with no notice.
   * The guide and the picture of an `embed` stop above it. */
  noticeBand: number;
}

/** One chapter video of `aula export`: its scene file, the MP4 file to write, the frame of the
 * scene for each of its video frames (`VideoChapter.frames`), the size and rate to draw it at,
 * and the captions to draw over its frames: each over the video frames `from..to` of the chapter
 * (`CaptionBlock`), as the engine's draw commands (`captionPicture`). */
export interface Clip {
  scene: string;
  out: string;
  frames: Uint32Array;
  width: number;
  height: number;
  fps: number;
  captions: readonly { from: number; to: number; over: Overlay }[];
}

/** The narrators of each voice (src/aula-voice.ts): a command asks for the narrator of its
 * project's voice. */
export type NarratorCapability = Capability<"narrator", Narrators>;

/** The result of timing a cue, kept between runs of one aula install (`keptCueTimes` of
 * aula-voice/node): `cli.ts` gives it, and a source checkout keeps nothing. */
export type CueTimesCapability = Capability<"cueTimes", CueTimes>;

/** The narrators of a new cue group (`group` of src/aula-voice.ts): a cue that fails stops only
 * the cues of its group. The series check gives one group to each video, so a failed cue fails
 * only its video. */
export type CueGroupCapability = Capability<"cueGroup", () => Narrators>;

/** The samples of stem files of the pinned music library (src/aula-voice.ts): from the model
 * cache. The first call downloads each file and checks its SHA-256. */
export type MusicCapability = Capability<"music", (files: readonly StemFile[]) => Promise<Int16Array[]>>;
/** The bytes of stem files of the music library, checked against their SHA-256: `aula web` and
 * `aula site` give them to the page. */
export type MusicFilesCapability = Capability<"musicFiles", (files: readonly StemFile[]) => Promise<Uint8Array[]>>;

/** The bytes of pinned files of aula's hosts (`projectFiles` of aula-voice), from the
 * asset cache: the first call downloads each missing file and checks its SHA-256. `aula site
 * --copy-assets` copies them into the site. */
export type HostedFilesCapability = Capability<"hostedFiles", (files: readonly PinnedFile[]) => Promise<Uint8Array[]>>;

/** aula-voice's weight file (src/aula-voice.ts): from the model cache. The first call downloads
 * the raw model, checks it and makes the file. `aula web` serves it to the page. */
export type WeightsCapability = Capability<"weights", () => Promise<Uint8Array>>;

/** Output lines: `out` and `write` to stdout, `err` to stderr. */
export interface LogLike {
  out(line: string): void;
  write(text: string): void;
  err(line: string): void;
}
export type LogCapability = Capability<"log", LogLike>;

/** The process environment that child processes inherit, the system's temporary folder (the
 * work files of one command), and how many jobs run at once (the available parallelism). */
interface EnvLike {
  variables: Readonly<Record<string, string | undefined | null>>;
  temp: string;
  parallelism: number;
}
export type EnvCapability = Capability<"env", EnvLike>;

/** `ffmpeg` with `args`, quiet, with `input` writing its stdin; it ends when ffmpeg ends, and its
 * error has ffmpeg's message. A render task gets it in place of `spawn`. */
export type FfmpegCapability = Capability<
  "ffmpeg",
  (args: readonly string[], input: (stdin: Writable) => Promise<void>) => Promise<void>
>;

/** What a task of the worker pool may use in Node (pool-worker.ts gives it): files, the log, the
 * narrator of its worker and ffmpeg. It has no pool and no `spawn`, so a task cannot put a task on
 * the pool and wait for it. */
export type TaskCapabilities = Capabilities<FfmpegCapability | FsCapability | LogCapability | NarratorCapability>;
