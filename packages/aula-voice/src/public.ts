// The types of the entry `@beff/aula-voice`, whose code is index.ts. They name only the types of aula-text-voice and of the browser: they ship on npm.

import type { SpeakOptions, VoiceOptions } from "./generated/text-voice.ts";

/** A voice that speaks a text in the page. */
export interface Voice {
  /** Speaks `text`: one sentence, or a list of sentences. It ends when the sound ends or stops, and a new call stops the one before it. Call it inside a click: a
   * browser starts the sound of a page only there. */
  speak(text: string | readonly string[], options?: SpeakOptions | null | undefined): Promise<void>;
  /** Stops the sound of `speak`. */
  stop(): void;
  /** The speech of `text`: one sentence, or a list of sentences. It does not play. */
  audio(text: string | readonly string[], options?: SpeakOptions | null | undefined): Promise<AudioBuffer>;
  /** Stops the sound and frees the memory of the voice. The voice does not speak again. */
  close(): void;
}

/** Loads the voice of aula for `language`: it can speak when the promise resolves. The first visit of a person downloads its files, and
 * the browser keeps them. */
export declare function loadVoice(options: VoiceOptions): Promise<Voice>;

export type { SpeakOptions, VoiceOptions } from "./generated/text-voice.ts";
