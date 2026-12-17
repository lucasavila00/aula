// The DIY capabilities of the aula tools: every effect (files, child processes, threads) is a
// service that `cli.ts` provides once and tests replace with plain fakes. Values built from them
// (the pool, the bundler, the source maps) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capabilities, Capability } from "@beff/diy";
import type { Worker, WorkerOptions } from "node:worker_threads";

import type { Narrators } from "aula-voice";
import type { StemFile } from "aula-music";
import type { CueTimes, FsCapability } from "aula-voice/node";
import type { HostedFile, Overlay, Sheet } from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import type { SpawnCapability } from "aula-project/node";

/** Watches the files of `folder` (`node:fs` `watch`): calls `changed` with the path of the file each
 * time a file changes, or with `folder` when the change has no file name. */
type WatchLike = (folder: string, changed: (path: string) => void) => { close(): void };
export type WatchCapability = Capability<"watch", WatchLike>;

/** Imports a module of the user's root (`import(url)`), with the module hooks of the CLI
 * (`load-user.ts`). */
export type LoadUserModuleCapability = Capability<"loadUserModule", (url: string) => Promise<unknown>>;

/** Starts a worker thread (`new Worker`): the Node transport of the worker pool. */
export type ThreadCapability = Capability<"thread", (entry: URL, options: WorkerOptions) => Worker>;

/** One job of the renderer: one contact sheet of a chapter (`previewPlan` of the engine),
 * with its scene file and the folder of the pictures of the chapter. */
export interface Pictures {
  scene: string;
  out: string;
  page: Sheet;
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
/** The bytes of hosted files of aula's hosts (`hosted` of the paths of a site), from the asset
 * cache: the first call downloads each missing file and checks its SHA-256. `aula site
 * --copy-assets` copies them into the site, and `aula web` serves them. */
export type HostedFilesCapability = Capability<"hostedFiles", (files: readonly HostedFile[]) => Promise<Uint8Array[]>>;

/** The process environment that child processes inherit, the system's temporary folder (the
 * work files of one command), the cores that this process may use, and the free memory of the
 * machine now, in bytes: the pool reads it before it starts workers. */
interface EnvLike {
  variables: Readonly<Record<string, string | undefined | null>>;
  temp: string;
  cores: number;
  freeMemory(): number;
}
export type EnvCapability = Capability<"env", EnvLike>;

/** What a task of the worker pool may use in Node (pool-worker.ts gives it): files, the log, the
 * narrator of its worker and child processes (ffmpeg). It has no thread, so a task cannot make a
 * pool, put a task on it and wait for it. */
export type TaskCapabilities = Capabilities<FsCapability | LogCapability | NarratorCapability | SpawnCapability>;
