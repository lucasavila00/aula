// The DIY capabilities of the aula tools: every effect (files, drawing, the network) is a
// service that `bare/run.ts` provides once and tests replace with plain fakes. Values built from them
// (the bundler, the source maps) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capability } from "@beff/diy";

import type { HostedFile, Overlay, Sheet } from "aula-engine";
import type { ImportMap } from "aula-project";
import type { LoadModule } from "aula-project/program";

/** What the bundler uses of `esbuild-wasm`. */
export type Esbuild = Pick<typeof import("esbuild-wasm"), "build" | "stop">;

/** The TypeScript compiler. */
export type TypeScript = typeof import("typescript");

/** How a run bundles a repository and loads the modules of its bundle, which has one file for each
 * part. */
interface RepositoryModules {
  /** Starts esbuild. */
  readonly esbuild: () => Promise<Esbuild>;
  /** Loads the TypeScript compiler. */
  readonly typescript: () => Promise<TypeScript>;
  /** The folder of the declarations that a check of the types reads (scripts/build-bare.ts). */
  readonly types: string;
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
interface Pictures {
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
 * --copy-cdn` copies them into the site. */
export type HostedFilesCapability = Capability<"hostedFiles", (files: readonly HostedFile[]) => Promise<Uint8Array[]>>;

/** The environment variables, and the system's temporary folder (the work files of one command). */
interface EnvLike {
  variables: Readonly<Record<string, string | undefined | null>>;
  temp: string;
}
export type EnvCapability = Capability<"env", EnvLike>;
