// The saved video of a prebuilt page (crates/aula-stage/src/saved.rs), in the module of the sampler
// (crates/aula-sampler): which files to load at a position, and the sound of the player from the loaded parts. This file
// only moves the values in and out of the memory of the module.

import { fault } from "./errors.ts";
import type { Time } from "./generated/interfaces/aula-engine-engine.js";
import type { SamplerExports } from "./generated/sampler-exports.ts";

/** A scene or a picture of a video. */
export interface SavedVideoFile {
  kind: "scene" | "picture";
  /** Its size. */
  bytes: number;
  /** The chapters that show it, in order. */
  chapters: readonly number[];
}

/** The samples of the sound of a chapter, and of its music after them. */
export interface SavedVideoSound {
  samples: number;
  tail: number;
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

/** A request for the bytes `first` to `last` of the file `file`: the sound of chapter `n` is file `n`, and the scenes and
 * the pictures come after the sounds. */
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
export function stage(e: SamplerExports, data: Uint8Array | Int32Array | Uint32Array): void {
  const at = e.stage(data.byteLength);
  new Uint8Array(e.memory.buffer, at, data.byteLength).set(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  );
}

/** The error that the last call of the module kept. */
export const problemOf = (e: SamplerExports): string =>
  new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.error_ptr(), e.error_len()));

/** The open video of the module: a module has one. */
export class SavedVideo {
  readonly #exports: SamplerExports;

  /** @internal Made by `SamplerModule.openVideo`. */
  constructor(exports: SamplerExports, sounds: readonly SavedVideoSound[], files: readonly SavedVideoFile[]) {
    this.#exports = exports;
    const list = [
      sounds.length,
      ...sounds.flatMap(({ samples, tail }) => [samples, tail]),
      ...files.flatMap(({ kind, bytes, chapters }) => [kind === "scene" ? 0 : 1, bytes, chapters.length, ...chapters]),
    ];
    stage(exports, new Uint32Array(list));
    this.#check(exports.saved_open());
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
    const e = this.#exports;
    const length = e.saved_take(file);
    return new Uint8Array(e.memory.buffer.slice(e.saved_bytes_ptr(), e.saved_bytes_ptr() + length));
  }

  /** The first sample of each chapter in the sound of the player. */
  starts(): number[] {
    return this.#words(this.#exports.saved_starts());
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

  #words(length: number): number[] {
    const e = this.#exports;
    return [...new Uint32Array(e.memory.buffer, e.saved_words_ptr(), length)];
  }

  #check(status: number): void {
    if (status < 0) fault(problemOf(this.#exports), "build the site again");
  }
}
