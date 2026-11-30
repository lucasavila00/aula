// The DIY capabilities of the page: every effect (the server, time, sound) is a service that
// the entry file (src/main.ts) provides once and tests replace with plain fakes.
//
// `files` and `build` are the page's only ways to the videos. Today the Node server of
// `lonim web` provides both over HTTP (src/http.ts). A build that runs in the browser
// (lonim#1) provides them itself, from a local checkout and a narrator in the page.

import type { Capability } from "@beff/diy";

import type { Progress, Video } from "@beff/lonim-cli/src/web/types.ts";
import type { LottieAnimation } from "./parsers.ts";

/** One built section: its narration (a 16-bit mono PCM WAV file) and its Lottie animation. */
export interface SectionFiles {
  wav: ArrayBuffer;
  animation: LottieAnimation;
}

/** The videos and the files of their built sections. */
export interface FilesLike {
  /** The videos to list. */
  videos(): Promise<Video[]>;
  /** Section `index` of video `slug`; waits while the build has not written it yet. */
  section(slug: string, index: number): Promise<SectionFiles>;
}
export type FilesCapability = Capability<"files", FilesLike>;

/** The build of a video, which runs while the video plays. */
export interface BuildLike {
  /** Starts the build of `slug`, unless one runs. */
  watch(slug: string): Promise<void>;
  /** The viewer sought to video second `seconds`: the build makes that section next. */
  seek(slug: string, seconds: number): Promise<void>;
  /** The timeline, the status line and the error of the build of `slug`. */
  progress(slug: string): Promise<Progress>;
}
export type BuildCapability = Capability<"build", BuildLike>;

/** Time: `sleep(ms)` resolves after `ms` milliseconds. */
export interface ClockLike {
  sleep(ms: number): Promise<void>;
}
export type ClockCapability = Capability<"clock", ClockLike>;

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

/** One spoken word: its text, its character offset in the spoken text, and its start and end
 * in seconds from the start of the audio. */
export interface WordTime {
  text: string;
  char: number;
  start: number;
  end: number;
}

/** Speech of one text: mono samples at `sampleRate`, and each word's time. */
export interface Speech {
  samples: Float32Array;
  sampleRate: number;
  words: WordTime[];
}

/** Text to speech with word times. The Pages build configures one implementation
 * (src/narrator/): Kokoro on WebGPU in a worker, or a Kokoro server at a URL. */
export interface NarratorLike {
  /** Speaks `text` at `speed` (1 is normal). */
  speak(text: string, speed: number): Promise<Speech>;
  /** What the narrator does while it gets ready (loading a model); empty when ready. */
  status(): string;
}
export type NarratorCapability = Capability<"narrator", NarratorLike>;
