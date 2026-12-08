// The DIY capabilities of the app: every effect is a service that is made once and that tests
// replace with plain fakes.
//
// Two kinds come from outside the shared app:
// - `files`, the workspace source, is a build-time module that each entry injects: the Node build
//   reads prebuilt bundles and media over `aula web`'s HTTP routes, and the site build reads the
//   prebuilt `bundle.json` and `media/` that `aula site` wrote beside the page. In both builds, a
//   project `.zip` that the viewer drops or opens takes the place of the module's source
//   (src/zip.ts) and is the only path that lazy-loads `esbuild-wasm` in the browser.
// - The browser's services (time, sound, the narrator, modules, storage) come from src/services.ts,
//   from the `platform` (`window`) that the entry gives to `startApp`.
//
// From `files` and the narrator, the video build of @beff/aula-project makes `build`, whose
// state the player (src/player.ts) plays. Its capability types are @beff/aula-project's.

import type { Capability } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import type { WorkspaceBundle } from "@beff/aula-bundle";
import type { Speech as NarrationSpeech } from "@beff/aula-narration";
import type { Video, WorkspaceFiles } from "@beff/aula-project";
import type { FromProcessor, ToProcessor } from "./worklet.ts";

/** The result of fetching a prebuilt workspace bundle: diagnostics on build error, or the bundle. */
export type BundleResult = Either<Diagnostic[], WorkspaceBundle>;

/** The workspace source for the app: either a prebuilt `WorkspaceBundle` (`aula site` and
 * `aula web`), or raw source files (a project `.zip` when `bundle()` returns null). */
export interface FilesLike {
  /** The prebuilt bundle of the workspace (`aula site` and `aula web`), or null when the source
   * is raw files that must be bundled in the browser (a project `.zip`). */
  bundle(): Promise<BundleResult | null>;
  /** Raw source files for a project `.zip`; present only when `bundle()` returns null. */
  source?: WorkspaceFiles;
  /** The bytes of `path` (a clip of an `embed` or a picture of `m.Image`), or null when there is
   * no such file. */
  bytes(path: string): Promise<Uint8Array | null>;
  /** The precomputed videos of the workspace when the source already knows them (`bundle.json` of
   * `aula site`), so the sidebar renders before the engine loads; null when the build worker
   * should list them. */
  videos?(): Promise<Video[] | null>;
  /** Calls `changed` each time the workspace changes. */
  watch(changed: () => void): void;
}

/** What a files module's controls can do in the app. */
interface FilesControls {
  /** Opens the project zip `bytes`, named `name` (its file name without `.zip`), as a dropped
   * zip: in place of the module's files. When it has one video, it plays it. */
  open(bytes: Uint8Array, name: string): Promise<void>;
}

/** The parts of the sidebar where a files module puts its controls. */
interface FilesSlots {
  /** Above the list of videos: a question about a link. */
  notice: HTMLElement;
}

/** The module of an entry that provides `files`, with the view it needs, if any. */
export interface FilesModule {
  /** The workspace's source; null while there is none. */
  files(): FilesLike | null;
  /** Puts the module's controls into the sidebar. */
  mount?(slots: FilesSlots, controls: FilesControls): void;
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
}
export type AudioCapability = Capability<"audio", AudioLike>;

/** Speech of one text: mono samples at `sampleRate`, and each word's time. */
export type Speech = NarrationSpeech;
