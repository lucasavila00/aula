// The voice of a text (crates/aula-text-voice) on the thread that calls it. This file only moves the values in and out of the
// memory of the module: the rules of a text are in Rust.

import { type Either, parseJson } from "aula-contract/either";
import { problemOf, stage, textAt } from "aula-engine/core-module";

import type { ModelFile, SpokenText, VoiceOptions } from "./generated/text-voice.ts";
import type { TextVoiceExports } from "./generated/text-voice-exports.ts";

/** The speech of one sentence of a text. */
export interface SentenceSound {
  /** Its samples, and the silence before the next sentence. */
  readonly samples: Float32Array<ArrayBuffer>;
  /** The number of sentences of the text. */
  readonly sentences: number;
}

/** A voice that speaks a text. Each call holds its thread. A `Left` is the text of an error of aula. */
export class TextVoice {
  readonly #exports: TextVoiceExports;
  /** The text that the module has, and the number of its sentences. */
  #text: { readonly id: number; readonly sentences: number } | null | undefined = null;

  private constructor(exports: TextVoiceExports) {
    this.#exports = exports;
  }

  /** The voice that `options` asks for, in an instance of the module with the exports `e`. `load` gives its files: the model that
   * reads the text, and the voice. */
  static async open(
    e: TextVoiceExports,
    options: VoiceOptions,
    load: (file: ModelFile) => Promise<Uint8Array>,
  ): Promise<Either<string, TextVoice>> {
    const voice = new TextVoice(e);
    voice.#stageJson(options);
    const length = voice.#answer(e.open_voice());
    if (length._tag === "Left") return length;
    const read = parseJson(textAt(e, e.files_ptr(), length.right));
    if (read._tag === "Left") throw read.left;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- crates/aula-text-voice writes it from its type
    const files = read.right as [ModelFile, ModelFile];
    const [textModel, weights] = await Promise.all([load(files[0]), load(files[1])]);
    stage(e, textModel);
    const reader = voice.#answer(e.load_text_model());
    if (reader._tag === "Left") return reader;
    stage(e, weights);
    const loaded = voice.#answer(e.load_voice());
    return loaded._tag === "Left" ? loaded : { _tag: "Right", right: voice };
  }

  /** The speech of the sentence `sentence` (from 0) of `text`, 48,000 samples a second. Another `id` is another text. */
  speak(id: number, text: SpokenText, sentence: number): Either<string, SentenceSound> {
    const e = this.#exports;
    if (this.#text?.id !== id) {
      this.#text = null;
      this.#stageJson(text);
      const sentences = this.#answer(e.read_text());
      if (sentences._tag === "Left") return sentences;
      this.#text = { id, sentences: sentences.right };
    }
    const spoken = this.#answer(e.speak(sentence));
    if (spoken._tag === "Left") return spoken;
    const samples = new Float32Array(e.memory.buffer, e.samples_ptr(), spoken.right).slice();
    return { _tag: "Right", right: { samples, sentences: this.#text.sentences } };
  }

  /** The speech of the last `speak`, as a piece of a sound from its sample `start` (crates/aula-sound/src/flac.rs). */
  pack(start: number): Uint8Array<ArrayBuffer> {
    const e = this.#exports;
    const size = e.pack(start);
    return new Uint8Array(e.memory.buffer, e.packed_ptr(), size).slice();
  }

  #stageJson(value: SpokenText | VoiceOptions): void {
    stage(this.#exports, new TextEncoder().encode(JSON.stringify(value)));
  }

  /** `status`, the answer of a call that can fail. */
  #answer(status: number): Either<string, number> {
    return status < 0 ? { _tag: "Left", left: problemOf(this.#exports) } : { _tag: "Right", right: status };
  }
}
