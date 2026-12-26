// The saved video of the page (crates/aula-stage/src/saved.rs), in the module of the sampler
// (crates/aula-sampler): which files to load at a position, and the sound of the player from the loaded parts. This file
// only moves the values in and out of the memory of the module.

import { fault } from "./errors.ts";
import type { Time } from "./generated/interfaces/aula-engine-engine.js";
import type { BedMix } from "./generated/interfaces/aula-engine-music.js";
import type { SamplerExports } from "./generated/sampler-exports.ts";

/** The exports that a core module needs to take bytes and to tell its error. */
interface Staged {
  memory: { buffer: ArrayBuffer };
  stage(length: number): number;
  error_ptr(): number;
  error_len(): number;
}

/** A sentence that the voice speaks: its place in the video, and its tokens followed by the frames of each one. */
export interface SpokenSentence {
  chapter: number;
  cue: number;
  index: number;
  sentence: Uint32Array<ArrayBuffer>;
}

/** The timeline of a saved video, from its samples. */
export interface SavedTimeline {
  /** The samples in a second. */
  sampleRate: number;
  /** The start and the end of each chapter. */
  chapters: { start: Time; end: Time }[];
  /** The time of each sample that the caller gave. */
  times: Map<number, Time>;
}

/** The timeline of the video whose chapters have `lengths` samples, with the times of its samples `samples`. */
export function savedTimeline(
  e: SamplerExports,
  lengths: readonly number[],
  samples: ReadonlySet<number>,
): SavedTimeline {
  stage(e, new Uint32Array([lengths.length, ...lengths, ...samples]));
  const length = e.saved_timeline();
  const numbers = new Float64Array(e.memory.buffer, e.saved_seconds_ptr(), length).values();
  const next = (): number => numbers.next().value ?? fault("the timeline of the video ends too soon", "report it");
  const time = (): Time => ({ sample: next(), seconds: next() });
  const sampleRate = next();
  const chapters = lengths.map(() => ({ start: time(), end: time() }));
  return { sampleRate, chapters, times: new Map([...samples].map((sample) => [sample, { sample, seconds: next() }])) };
}

/** A request for the bytes `first` to `last` of the file `file` (`SavedVideo.names`). */
export interface LoadRequest {
  id: number;
  file: number;
  first: number;
  last: number;
}

/** A piece of the sound of the player: `samples` from its sample `start`. The pieces follow each other with no gap. */
export interface VideoPiece {
  index: number;
  start: number;
  samples: Float32Array<ArrayBuffer>;
}

/** Writes the bytes of `data` where the next call of the module reads them. */
export function stage(e: Staged, data: Uint8Array | Int32Array | Uint32Array | Float32Array): void {
  const at = e.stage(data.byteLength);
  new Uint8Array(e.memory.buffer, at, data.byteLength).set(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  );
}

/** The error that the last call of the module kept. */
export const problemOf = (e: Staged): string =>
  new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.error_ptr(), e.error_len()));

/** The open video of the module: a module has one. */
export class SavedVideo {
  readonly #exports: SamplerExports;

  /** The name of each file, by its index. */
  readonly names: readonly string[];

  /** @internal Made by `SamplerModule.openVideo`. */
  constructor(exports: SamplerExports, times: Uint8Array) {
    this.#exports = exports;
    stage(exports, times);
    const length = exports.saved_open();
    this.#check(length);
    this.names = new TextDecoder().decode(this.#bytes(length)).split("\n");
  }

  /** Takes the WAV file of the stem `index` of the music. */
  stem(index: number, wav: Uint8Array): void {
    stage(this.#exports, wav);
    this.#check(this.#exports.saved_stem(index));
  }

  /** The player plays the music with the mix `mix`. Each stem came before. */
  music(mix: BedMix): void {
    const { pulse, piano, pad, bass } = mix.ducksDb;
    const times = [mix.holdSeconds, mix.duckLeadSeconds, mix.releaseDelaySeconds, mix.duckReleaseSeconds] as const;
    this.#check(this.#exports.saved_music(mix.underVoiceLu, ...times, mix.cardDuckDb, pulse, piano, pad, bass));
  }

  /** The sentence to speak next: null when there is none. */
  next(): SpokenSentence | null | undefined {
    const [chapter, cue, index, ...sentence] = this.#words(this.#exports.saved_next());
    if (chapter == null || cue == null || index == null) return null;
    return { chapter, cue, index, sentence: new Uint32Array(sentence) };
  }

  /** Takes the speech of a sentence of `next`. */
  speech({ chapter, cue, index }: Omit<SpokenSentence, "sentence">, samples: Float32Array): void {
    stage(this.#exports, samples);
    this.#check(this.#exports.saved_speech(chapter, cue, index));
  }

  /** The player plays at `rate` samples a second. No piece is made before. */
  rate(rate: number): void {
    this.#check(this.#exports.saved_rate(rate));
  }

  /** The player plays at `speed`: each piece is made again from the loaded parts. */
  speed(speed: number): void {
    this.#check(this.#exports.saved_speed(speed));
  }

  /** The player is at second `at` of the video: the files and the pieces far from it go. */
  place(at: number): void {
    this.#exports.saved_place(at);
  }

  /** The requests to stop, by their id, and the new ones, the first to send first. */
  plan(): { stop: number[]; start: LoadRequest[] } {
    const [stops = 0, ...rest] = this.#words(this.#exports.saved_plan());
    const start: LoadRequest[] = [];
    for (let i = stops; i < rest.length; i += 4) {
      const [id = 0, file = 0, first = 0, last = 0] = rest.slice(i, i + 4);
      start.push({ id, file, first, last });
    }
    return { stop: rest.slice(0, stops), start };
  }

  /** Takes the next bytes of the answer of request `id`. The bytes of a request that stopped are dropped. */
  put(id: number, bytes: Uint8Array): void {
    stage(this.#exports, bytes);
    this.#check(this.#exports.saved_put(id));
  }

  /** True while a request is in work. */
  loading(): boolean {
    return this.#exports.saved_loading() !== 0;
  }

  /** The loaded scenes and pictures near the position, by their file. */
  files(): number[] {
    return this.#words(this.#exports.saved_files());
  }

  /** Takes the bytes of the loaded scene or picture `file`, one time: keep them while `files` has it. */
  take(file: number): Uint8Array<ArrayBuffer> {
    return this.#bytes(this.#exports.saved_take(file));
  }

  /** Makes the next piece after the position: null when no piece can be made now. */
  make(): VideoPiece | null | undefined {
    const e = this.#exports;
    const length = e.saved_make();
    this.#check(length);
    if (length === 0) return null;
    const at = e.saved_piece_ptr();
    return {
      index: e.saved_piece_index(),
      start: e.saved_piece_start(),
      samples: new Float32Array(e.memory.buffer.slice(at, at + 4 * length)),
    };
  }

  /** The indexes of the pieces that the player keeps. Another piece that `make` gave is not valid any more. */
  pieces(): number[] {
    return this.#words(this.#exports.saved_pieces());
  }

  #bytes(length: number): Uint8Array<ArrayBuffer> {
    const e = this.#exports;
    return new Uint8Array(e.memory.buffer.slice(e.saved_bytes_ptr(), e.saved_bytes_ptr() + length));
  }

  #words(length: number): number[] {
    const e = this.#exports;
    return [...new Uint32Array(e.memory.buffer, e.saved_words_ptr(), length)];
  }

  #check(status: number): void {
    if (status < 0) fault(problemOf(this.#exports), "build the site again");
  }
}
