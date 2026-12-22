// The DIY capabilities of the aula tools: every effect (files, child processes, threads) is a
// service that `cli.ts` provides once and tests replace with plain fakes. Values built from them
// (the pool, the bundler, the source maps) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capabilities, Capability } from "@beff/diy";
import type { Worker, WorkerOptions } from "node:worker_threads";

import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import type { AssetsCapability, HostedFile, Overlay, RunStorageCapability, Sheet } from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import type { ImportMap } from "aula-project";
import type { LoadModule, SpawnCapability } from "aula-project/node";

/** Watches the files of `folder` (`node:fs` `watch`): calls `changed` with the path of the file each
 * time a file changes, or with `folder` when the change has no file name. */
type WatchLike = (folder: string, changed: (path: string) => void) => { close(): void };
export type WatchCapability = Capability<"watch", WatchLike>;

/** Starts a worker thread (`new Worker`): the Node transport of the worker pool. */
export type ThreadCapability = Capability<"thread", (entry: URL, options: WorkerOptions) => Worker>;

/** What the bundler uses of `esbuild-wasm`. */
export type Esbuild = Pick<typeof import("esbuild-wasm"), "build" | "stop">;

/** How a run bundles a repository and loads the modules of its bundle, which has one file for each
 * part. */
export interface RepositoryModules {
  /** Starts esbuild. */
  readonly esbuild: () => Promise<Esbuild>;
  /** The folder where the files of each bundle get a folder of their own. */
  readonly folder: string;
  /** The URL of the module of each package that aula provides to the videos. */
  readonly provided: ImportMap;
  /** Imports a file of a bundle by its URL, with the files that it imports. */
  readonly load: LoadModule;
}
export type RepositoryModulesCapability = Capability<"repositoryModules", RepositoryModules>;

/** One job of the renderer: one contact sheet of a chapter (`previewPlan` of the engine),
 * with its scene file and the folder of the pictures of the chapter. */
export interface Pictures {
  scene: string;
  out: string;
  page: Sheet;
  /** Draw the dashed guide of the safe area on each still (the default of `preview`). */
  guides: boolean;
}

/** Draws frames of a scene to pictures. */
export interface Drawing {
  /** Writes the pictures of the page of `job`: each tile as `<out>/<folder>/<name>.png`, and the contact
   * sheet `<out>/<folder>/<file>` that tiles them. Gives the path of the sheet. */
  readonly pictures: (job: Pictures) => Promise<string>;
  /** The PNG file of the first frame of `scene`: a thumbnail. */
  readonly firstFrame: (scene: Uint8Array) => Promise<Uint8Array>;
  /** Draws the frames of `job` and gives them to ffmpeg, which encodes them to the file `job.out`. Gives
   * how ffmpeg ended, as `FfmpegCapability` does. */
  readonly clip: (job: Clip) => Promise<Ran | null | undefined>;
  /** Bytes that name the renderer: they change when the pictures of a scene can change. The hash of a
   * chapter video has them. */
  readonly renderer: () => Promise<Uint8Array>;
}
export type DrawCapability = Capability<"draw", Drawing>;

/** One chapter video of `aula export`: its scene file, the MP4 file to write, the frame of the
 * scene for each of its video frames (`VideoChapter.frames`), the size to draw it at, the
 * captions to draw over its frames: each over the video frames `from..to` of the chapter
 * (`CaptionBlock`), as the engine's draw commands (`captionPicture`), and all the arguments of
 * ffmpeg, which reads the frames from its stdin (`ExportChapter.ffmpeg`). */
export interface Clip {
  scene: string;
  out: string;
  frames: Uint32Array;
  width: number;
  height: number;
  captions: readonly { from: number; to: number; over: Overlay }[];
  ffmpeg: readonly string[];
}

/** How a program ended: its exit code (null after a signal) and its output. */
export interface Ran {
  code: number | null | undefined;
  signal: string | null | undefined;
  stdout: string;
  stderr: string;
}

/** Runs ffmpeg with `args` and an empty stdin. Null when ffmpeg is not on the PATH. */
export type Ffmpeg = (args: readonly string[]) => Promise<Ran | null | undefined>;
export type FfmpegCapability = Capability<"ffmpeg", Ffmpeg>;

/** The bytes of hosted files of aula's hosts (`hosted` of the paths of a site), from the asset
 * cache: the first call downloads each missing file and checks its SHA-256. `aula build
 * --copy-cdn` copies them into the site, and `aula dev` serves them. */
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

/** What a task of the worker pool may use in Node (pool-worker.ts gives it): aula's files and the
 * values of its worker (the renderer), files, the log, the narrator of its worker and child
 * processes (ffmpeg). It has no thread, so a task cannot make a
 * pool, put a task on it and wait for it. */
export type TaskCapabilities = Capabilities<
  AssetsCapability | FsCapability | LogCapability | NarratorCapability | RunStorageCapability | SpawnCapability
>;
