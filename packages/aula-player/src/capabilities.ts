// The DIY capabilities of the app: every effect is a service that is made once and that tests
// replace with plain fakes.
//
// Two kinds come from outside the shared app:
// - `files`, the workspace source, which the entry injects: the site bundle (`bundle-<build
//   id>.json`) and `media/` of the site root, as `aula site` writes them and `aula web` serves
//   them (src/site-bundle.ts). The
//   browser never bundles code.
// - The browser's services (time, sound, the narrator, modules, storage) come from src/services.ts,
//   from the `platform` (`window`) that the entry gives to `createApp`.
//
// From `files` and the narrator, the video build of aula-video makes `build`, whose
// state the player (src/player.ts) plays. Its capability types are aula-video's.

import type { Capability } from "@beff/diy";
import type { Either, Diagnostic, NarrationCatalog, PinnedFile, SitePaths } from "aula-engine";
import type { WorkspaceBundle } from "aula-project";
import type { Speech as NarrationSpeech } from "aula-voice";
import type { Listing } from "aula-site";
import type { FromProcessor, ToProcessor } from "./worklet.ts";

/** A prebuilt workspace as the page has it: its name, the path of its entry file from the site
 * root (the build worker imports it, and the files that it imports), and whether its drafts
 * stay in the list. */
export type BuiltWorkspace = Pick<WorkspaceBundle, "name" | "entry" | "includeDrafts">;

/** The result of fetching a prebuilt workspace bundle: diagnostics on build error, or the bundle. */
export type BundleResult = Either<Diagnostic[], BuiltWorkspace>;

/** The workspace source for the app: a prebuilt `WorkspaceBundle` (`aula site` and `aula web`). */
export interface FilesLike {
  /** The prebuilt bundle of the workspace. */
  bundle(): Promise<BundleResult>;
  /** The bytes of `path` (a clip of an `embed` or a picture of `m.Image`), or null when there is
   * no such file. */
  bytes(path: string): Promise<Uint8Array | null | undefined>;
  /** What the site lists (its title, its series and their videos), from the site bundle, so the
   * list shows before the engine loads; null when the bundle has diagnostics, and the build
   * worker lists them. */
  listing(): Promise<Either<Diagnostic[], Listing>>;
  /** The paths of the site (`SiteBundle.paths` of aula-site): the page builds none. It rejects
   * when the bundle has diagnostics. */
  paths(): Promise<SitePaths>;
  /** The absolute URL of the hosted file `file`, found by its SHA-256 in the hosted files of the
   * paths. A file that the site does not list rejects with an error that names it. */
  hostedUrl(file: Pick<PinnedFile, "name" | "sha256">): Promise<string>;
  /** The engine's catalog (`SiteBundle.catalog` of aula-site): the voices and the narration
   * languages, for the page, which has no engine on its main thread. It rejects when the bundle
   * has diagnostics. */
  catalog(): Promise<NarrationCatalog>;
  /** Calls `changed` each time the workspace changes. */
  watch(changed: () => void): void;
}

/** The module of an entry that provides `files`. */
export interface FilesModule {
  /** The workspace's source; null while there is none. */
  files(): FilesLike | null | undefined;
}

/** Sound on one audio clock (Web Audio). */
export interface AudioLike {
  /** Starts the clock and plays one silent sample. Call it inside a click: Safari starts sound
   * only in a context that a click started. It resolves when the clock runs. While the system
   * interrupts the sound, it waits for the end of the interruption. It rejects when the browser
   * does not start the sound. */
  resume(): Promise<void>;
  /** Calls `listener` after each change of the clock's state: it stops or it runs. */
  changed(listener: () => void): void;
  /** Reads the clock's state now. A change that the browser did not tell (its event is late, or
   * it does not come) acts as a change: the `changed` listeners and a wait of `resume` see it. The
   * page calls it at each animation frame (#862). */
  check(): void;
  /** The clock, in seconds: the audio time of the next sample that the audio thread makes. */
  now(): number;
  /** The audio time of the sample that the speaker plays now: the clock less the latency of the
   * output. It does not go back. The picture follows it. */
  heard(): number;
  /** True while the clock runs. */
  running(): boolean;
  /** Sends `message` to the processor that makes the player's sound (worklet.ts), and moves the
   * buffers of `transfer` to it (no copy). */
  send(message: ToProcessor, transfer: ArrayBuffer[]): void;
  /** Calls `listener` with each message of the processor. */
  listen(listener: (message: FromProcessor) => void): void;
  /** The output level, from 0 (silent) to 1. */
  volume(level: number): void;
  /** The rate of the audio context: the rate of the device. The build mixes the sound at this
   * rate, so the processor plays its samples as they are, and neither the browser nor the system
   * resamples them (#1110). It makes the context. */
  rate(): number;
  /** Calls `listener` with the rate of the audio context when the page makes it (its first use),
   * or at once when it exists. */
  made(listener: (rate: number) => void): void;
}
export type AudioCapability = Capability<"audio", AudioLike>;

/** Speech of one text: mono samples at `sampleRate`, and each word's time. */
export type Speech = NarrationSpeech;
