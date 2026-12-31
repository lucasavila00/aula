// The voice (crates/aula-browser-voice) on the thread that calls it: the speech of a sentence whose sounds and times are
// prepared. This file only moves the values in and out of the memory of the module.

import { problemOf, stage } from "aula-engine/core-module";

import type { VoiceExports } from "./generated/voice-exports.ts";

/** The WebAssembly module of the voice. A bundler finds the file by this URL: only the code that speaks names it. */
const MODULE = new URL("./generated/voice.wasm", import.meta.url);

/** Gives the compiled module of the WebAssembly file at `url`, a file of this package. */
export type CompileWasm = (url: URL) => Promise<WebAssembly.Module>;

/** A loaded voice. Each call holds its thread while the voice speaks: a page speaks in a worker (`openVoice`). */
export class PreparedVoice {
  readonly #exports: VoiceExports;

  private constructor(exports: VoiceExports) {
    this.#exports = exports;
  }

  /** The voice of the weight file `weights`. */
  static async load(wasm: CompileWasm, weights: Uint8Array): Promise<PreparedVoice> {
    const instance = await WebAssembly.instantiate(await wasm(MODULE));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of crates/aula-browser-voice
    const exports = instance.exports as unknown as VoiceExports;
    stage(exports, weights);
    if (exports.load() < 0) throw new Error(problemOf(exports));
    return new PreparedVoice(exports);
  }

  /** The speech of a sentence, 48,000 samples a second. `sentence` is the list of `speak` of crates/aula-browser-voice. */
  speak(sentence: Uint32Array): Float32Array<ArrayBuffer> {
    const e = this.#exports;
    stage(e, sentence);
    const samples = e.speak();
    if (samples < 0) throw new Error(problemOf(e));
    const at = e.samples_ptr();
    return new Float32Array(e.memory.buffer.slice(at, at + 4 * samples));
  }
}
