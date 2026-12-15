// The DIY capabilities of the aula tools: every effect (files, time, child processes, the
// renderer) is a service that `cli.ts` provides once and tests replace with plain fakes.

import type { Capabilities, Capability } from "@beff/diy";
import type { spawn } from "node:child_process";
import type { Writable } from "node:stream";
import type { Worker, WorkerOptions } from "node:worker_threads";

import type { PinnedFile, Narrators } from "aula-voice";
import type { StemFile } from "aula-music";
import type { CueTimes, FsCapability } from "aula-voice/node";
import type { PicturePage } from "aula-video";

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

/** One chapter video of `aula export`: its scene file, the MP4 file to write, the second of the
 * chapter of its first frame, its number of frames, and the size and rate to draw it at. */
export interface Clip {
  scene: string;
  out: string;
  from: number;
  frames: number;
  width: number;
  height: number;
  fps: number;
}

/** The look of a caption of `aula export`, in pixels of the frame (`captionStyle`): the font
 * size, the line height, the padding of the box, its corner radius, the gap from its bottom edge
 * to the bottom of the frame, and the colours of the text and of the box (`0xRRGGBBAA`). */
export interface CaptionStyle {
  size: number;
  lineHeight: number;
  paddingX: number;
  paddingY: number;
  radius: number;
  bottom: number;
  color: number;
  background: number;
}

/** Captions of `aula export` to draw: each text (lines joined with a newline; empty for the
 * transparent picture) to the PNG file `out`, on a picture of `width`×`height`. */
export interface CaptionPictures {
  captions: readonly { text: string; out: string }[];
  width: number;
  height: number;
  style: CaptionStyle;
}

/** The renderer (crates/aula-render, a WebAssembly component): the frames of a scene as PNG
 * files, or as a video. */
export interface RenderLike {
  /** Writes the review pictures of one page of a chapter from its scene file:
   * `<out>/<folder>/<name>.png` at the frame of each tile, and the contact sheet
   * `<out>/<folder>/<sheet>` that tiles them. Returns the sheet path. */
  pictures(job: Pictures): Promise<string>;
  /** Writes the frames of one chapter as an H.264 MP4 file with no audio, at the size and rate
   * of its job (`ffmpeg`). */
  clip(job: Clip): Promise<void>;
  /** Writes each caption of `job` as a PNG file with a transparent background. */
  captions(job: CaptionPictures): Promise<void>;
}
export type RenderCapability = Capability<"render", RenderLike>;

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
interface LogLike {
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
