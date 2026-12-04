// The DIY capabilities of the app: every effect is a service that is made once and that tests
// replace with plain fakes.
//
// Two kinds come from outside the shared app:
// - `files`, the workspace's files, is a build-time module that each entry injects: the Node
//   build reads them over `aula web`'s HTTP routes, the site build from the tree of files that
//   `aula site` wrote beside the page, or from a folder the viewer opens (with its picker). In
//   both builds, a zip that the viewer drops or opens takes the place of the module's files
//   (src/zip.ts).
// - The browser's services (time, sound, the narrator, esbuild, modules, storage) come from
//   src/services.ts, from the `platform` (`window`) that the entry gives to `startApp`.
//
// From `files` and the narrator, the video build of @beff/aula-project makes `build`, whose
// state the player (src/player.ts) plays. Its capability types are @beff/aula-project's.

import type { Capability } from "@beff/diy";
import type { Speech as NarrationSpeech } from "@beff/aula-narration";
import type { Video } from "@beff/aula-project";

/** The files of the workspace, by paths from its root (`/`-separated, no leading `/`). */
export interface FilesLike {
  /** The name of the folder or the zip: a project at its root has this name. */
  name(): Promise<string>;
  /** The text of `path`, or null when there is no such file. */
  read(path: string): Promise<string | null>;
  /** The bytes of `path` (a clip of an `embed`), or null when there is no such file. */
  bytes(path: string): Promise<Uint8Array | null>;
  /** The names of the subfolders of `folder` ("" is the root). */
  list(folder: string): Promise<string[]>;
  /** The precomputed videos of the workspace when the source already knows them (`tree.json` of
   * `aula site`), so the sidebar renders before esbuild and the engine load; null when the build
   * worker should list them. */
  videos?(): Promise<Video[] | null>;
  /** Calls `changed` each time files that were read change. */
  watch(changed: () => void): void;
}

/** What a files module's controls can do in the app. */
interface FilesControls {
  /** The module's files changed (another folder): the app shows them. */
  changed(): void;
  /** Shows the message as an error. */
  fail(message: string): void;
  /** Opens the project zip `bytes`, named `name` (its file name without `.zip`), as a dropped
   * zip: in place of the module's files until the next `changed`. When it has one video, it
   * plays it. */
  open(bytes: Uint8Array, name: string): Promise<void>;
}

/** The parts of the sidebar where a files module puts its controls. */
interface FilesSlots {
  /** Above the list of videos: a question about a link. */
  notice: HTMLElement;
  /** In "Your own video", before "Open a .zip file": a folder picker. */
  own: HTMLElement;
  /** The short line under the open actions. */
  note: HTMLElement;
}

/** The module of an entry that provides `files`, with the view it needs, if any. */
export interface FilesModule {
  /** The workspace's files; null while there is none (no folder opened yet). */
  files(): FilesLike | null;
  /** Puts the module's controls into the sidebar. */
  mount?(slots: FilesSlots, controls: FilesControls): void;
}

/** A playing sound. A sound that starts or stops at full level in the middle of its waveform is
 * an audible click: so its level rises from 0 at its start, and falls to 0 before it stops. */
export interface Voice {
  /** Silences it: its level falls from 1 to 0 in `fade` seconds from audio time `at` (or from the
   * end of its rise, when that comes later), then it stops. */
  stop(at: number, fade: number): void;
}

/** Decoded samples, ready to play. */
export interface Sound {
  /** Its length, in seconds. */
  readonly duration: number;
  /** Plays from `offset` seconds into the sound, at audio time `when`. Its level rises from 0
   * to 1 in `fade` seconds. */
  start(when: number, offset: number, fade: number): Voice;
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
  /** The clock, in seconds. */
  now(): number;
  /** True while the clock runs. */
  running(): boolean;
  /** Mono samples at `rate` per second. */
  sound(samples: Float32Array<ArrayBuffer>, rate: number): Sound;
  /** The output level, from 0 (silent) to 1. */
  volume(level: number): void;
}
export type AudioCapability = Capability<"audio", AudioLike>;

/** Speech of one text: mono samples at `sampleRate`, and each word's time. */
export type Speech = NarrationSpeech;
