// The DIY capabilities of the app: every effect is a service that is made once and that tests
// replace with plain fakes.
//
// Two kinds come from outside the shared app:
// - `files`, the workspace's files, is a build-time module that each entry injects: the Node
//   build reads them over `aula web`'s HTTP routes, the Pages build from a folder the viewer
//   opens (with its picker) or from a project zip. In both builds, a zip that the viewer drops
//   or opens takes the place of the module's files (src/zip.ts).
// - The browser's services (time, sound, the narrator, esbuild, modules, storage) come from
//   src/services.ts, from the `platform` (`window`) that the entry gives to `startApp`.
//
// From `files` and the narrator, the app's in-browser build (src/build/) makes `build`, whose
// state the player (src/player.ts) plays.

import type { Capability } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";

import type { Speech as NarrationSpeech } from "@beff/aula-narration";
import type { BuildState, Video } from "./types.ts";

/** The part of a chapter's Lottie file that the player reads; lottie-web reads the rest. */
export interface LottieAnimation {
  /** Frames per second. */
  fr: number;
  layers: unknown[];
}

/** The files of the workspace, by paths from its root (`/`-separated, no leading `/`). */
export interface FilesLike {
  /** The name of the folder or the zip: a project at its root has this name. */
  name(): Promise<string>;
  /** The text of `path`, or null when there is no such file. */
  read(path: string): Promise<string | null>;
  /** The names of the subfolders of `folder` ("" is the root). */
  list(folder: string): Promise<string[]>;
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

/** Videos that the module ships as project zips (the Pages build's real videos). The app lists
 * them with the projects of its files, each video one time. */
interface Shelf {
  videos(): Promise<Video[]>;
  /** The project zip of video `name`. */
  zip(name: string): Promise<Uint8Array>;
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
  shelf?: Shelf;
  /** Puts the module's controls into the sidebar. */
  mount?(slots: FilesSlots, controls: FilesControls): void;
}

/** What a watch of a build gets. */
export interface BuildWatcher {
  /** Called with the build's state at once, then after each change. */
  changed(state: BuildState): void;
  /** The player's video second: the build draws a chapter after each cue only near it. */
  position(): number;
}

/** The build of the workspace's videos, which runs while a video plays. */
export interface BuildLike {
  /** The videos to list; a Left has the diagnostics of the workspace's code. */
  list(): Promise<Either<Diagnostic[], Video[]>>;
  /** Builds `name`, unless its build runs, and gives its state to `watcher` until the next
   * watch, also after the build ends: after an edit, the build makes the changed chapters
   * again. The builds of other videos stop after their current cue: the narrator speaks for the
   * video being watched. */
  watch(name: string, watcher: BuildWatcher): void;
  /** The viewer sought to video second `seconds`: the build makes that chapter next. */
  seek(name: string, seconds: number): void;
}
export type BuildCapability = Capability<"build", BuildLike>;

/** A playing sound; `stop()` silences it. */
export interface Voice {
  stop(): void;
}

/** Decoded samples, ready to play. */
export interface Sound {
  /** Its length, in seconds. */
  readonly duration: number;
  /** Plays from `offset` seconds into the sound, at audio time `when`. */
  start(when: number, offset: number): Voice;
}

/** Sound on one audio clock (Web Audio). */
export interface AudioLike {
  /** Starts the clock and plays one silent sample. Call it inside a click: Safari starts sound
   * only in a context that a click started. */
  unlock(): void;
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

/** Text to speech with word times. Each build has one implementation (src/narrator/): Kokoro
 * on WebGPU in a worker, or the narration API of `aula web`. */
export interface NarratorLike {
  /** Speaks `text` at `speed` (1 is normal). */
  speak(text: string, speed: number): Promise<Speech>;
  /** Calls `changed` with each step that the page shows in place of the build's step: while
   * the narrator gets ready (loading and starting a model), or while a speech is slow; and with
   * "" when there is none. */
  onStatus(changed: (status: string) => void): void;
}
export type NarratorCapability = Capability<"narrator", NarratorLike>;
