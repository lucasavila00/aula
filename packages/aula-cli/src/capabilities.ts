// The DIY capabilities of the aula tools: every effect (files, drawing, the network) is a
// service that `bare/run.ts` provides once and tests replace with plain fakes. Values built from them
// (the bundler, the source maps) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capability } from "@beff/diy";

import type { HostedFile } from "aula-engine";
import type { Clip, Pictures, Ran } from "aula-engine/site";
import type { ImportMap } from "aula-project";
import type { LoadModule } from "aula-project/program";

import type { ChapterAnswer, ChapterCall, ChapterStart } from "./chapter-isolates.ts";

/** The TypeScript compiler. */
export type TypeScript = typeof import("typescript");

/** How a run checks the types of a repository and loads the modules of its bundle, which has one file for each
 * part. */
interface RepositoryModules {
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

/** Runs work on chapters in other isolates of the run: each one starts with `start`, which gives the function of the
 * calls. The calls run at the same time, as far as the cores and the memory hold them. `printed` is what the code of the
 * chapters wrote in the call, to stdout or to stderr (`message`). */
export type IsolatesCapability = Capability<
  "isolates",
  (start: ChapterStart) => (call: ChapterCall) => Promise<{
    readonly value: ChapterAnswer["value"];
    readonly printed: readonly { readonly message: boolean; readonly text: string }[];
  }>
>;

/** Draws frames of a scene to pictures. */
export interface Drawing {
  /** Writes the pictures of the page of `job`: each tile as `<out>/<folder>/<name>.png`, and the contact
   * sheet `<out>/<folder>/<file>` that tiles them. Gives the path of the sheet. */
  readonly pictures: (job: Pictures) => Promise<string>;
  /** The PNG file of the first frame of the scene file `scene`: a thumbnail. */
  readonly firstFrame: (scene: string) => Promise<Uint8Array>;
  /** Draws the frames of `job` and gives them to ffmpeg, which encodes them to the file `job.out`. Gives
   * how ffmpeg ended, as `FfmpegCapability` does. */
  readonly clip: (job: Clip) => Promise<Ran | null | undefined>;
  /** Bytes that name the renderer: they change when the pictures of a scene can change. The hash of a
   * chapter video has them. */
  readonly renderer: () => Promise<Uint8Array>;
}
export type DrawCapability = Capability<"draw", Drawing>;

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

/** Whether the system asked the command to end (`SIGTERM`). From the first call, the signal does not kill the command:
 * the command ends its work. */
export type StoppingCapability = Capability<"stopping", () => boolean>;
