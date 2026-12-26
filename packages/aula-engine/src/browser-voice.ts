// The voice of a live page (crates/aula-browser-voice): the speech of a sentence that the build saved as tokens and times.
// This file only moves the values in and out of the memory of the module.

import type { Capabilities } from "@beff/diy";

import type { AssetsCapability } from "./files.ts";
import { fault } from "./errors.ts";
import type { BrowserVoiceExports } from "./generated/browser-voice-exports.ts";
import type { CoreModule } from "./load.ts";
import { problemOf, stage } from "./saved-video.ts";

/** The core module of the voice. A bundler finds the file by this URL: only the code that speaks names it. */
export const BROWSER_VOICE = new URL("./generated/browser-voice.wasm", import.meta.url);

/** The part of the WebAssembly API that the load uses (the lib of this package has no WebAssembly types). */
declare const WebAssembly: {
  instantiate(module: CoreModule): Promise<{ exports: unknown }>;
};

/** A loaded voice. */
export class BrowserVoice {
  readonly #exports: BrowserVoiceExports;

  private constructor(exports: BrowserVoiceExports) {
    this.#exports = exports;
  }

  /** The voice of the weight file `weights`. */
  static async load(capabilities: Capabilities<AssetsCapability>, weights: Uint8Array): Promise<BrowserVoice> {
    const instance = await WebAssembly.instantiate(await capabilities.assets.wasm(BROWSER_VOICE));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of crates/aula-browser-voice
    const exports = instance.exports as BrowserVoiceExports;
    stage(exports, weights);
    if (exports.load() < 0) fault(problemOf(exports), "build the site again");
    return new BrowserVoice(exports);
  }

  /** The speech of a sentence, 24,000 samples a second: `sentence` is the first sample of its sound in
   * the audio of the model and the sample after its last one, its tokens, then the frames of each one. */
  speak(sentence: Uint32Array): Float32Array<ArrayBuffer> {
    const e = this.#exports;
    stage(e, sentence);
    const samples = e.speak();
    if (samples < 0) fault(problemOf(e), "build the site again");
    const at = e.samples_ptr();
    return new Float32Array(e.memory.buffer.slice(at, at + 4 * samples));
  }
}
