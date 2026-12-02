// The narrator interface: the one shape of every narrator of aula, in the CLI and in the web
// app. A narrator owns its whole pipeline (text, phonemes, model, pauses, word times), so a
// narrator of another model can share nothing with the others.
//
// A narrator is a model and a voice. A backend is how that narrator runs, and each environment
// picks one. Only the backend's model call changes: the phonemizer, the batching, the pauses and
// the word times are this package's, so every backend of one narrator gives the same word times.
// aula has one narrator now: tiny-voca (M2), on ONNX Runtime Web's WebAssembly backend, in the
// CLI and in the browser. Its `time` is `speak` without the samples.

import type { WordTime } from "./align.ts";
import { speakTinyVoca, tinyVocaId, type TinyVocaParts } from "./tiny-voca.ts";
import type { Speech } from "./tokens.ts";

/** The clock of one text with no audio: the length of its speech, in samples at `sampleRate`,
 * and each word's time. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words: WordTime[];
}

/** Text to speech with word times. */
export interface Narrator {
  /** The identity of the voice: the model, its revision, the voice and the backend. It keys
   * the stored speech. */
  readonly id: string;
  /** The audio and the word times of `text` at `speed` (1 is normal). */
  speak(text: string, speed: number): Promise<Speech>;
  /** The word times and the length of `text` at `speed`, with no audio. */
  time(text: string, speed: number): Promise<Timing>;
  /** Calls `changed` with each step that a person sees while the narrator gets ready (the
   * download of a model, with its bytes, and each part of its start), and with "" when there is
   * none. A step is a short phrase with numbers (steps.ts). */
  onStatus(changed: (status: string) => void): void;
}

/** The id of the narrator of the `aula web` server, as the page sees it: the CLI's narrator of
 * that computer (tiny-voca). */
export const SERVER_NARRATOR_ID = "aula-web/server";

/** `load` on its first call, one time; a failed load is tried again on the next call. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return async () => {
    if (loading) return loading;
    const started = load();
    loading = started;
    let loaded = false;
    try {
      const value = await started;
      loaded = true;
      return value;
    } finally {
      if (!loaded) loading = null;
    }
  };
}

/** tiny-voca on `backend`: its pipeline around the model call of `load`, which loads on the
 * first text. The model gives the length of each token only with the audio, so
 * `time` is `speak` without the samples. */
export function tinyVocaNarrator(backend: string, load: () => Promise<TinyVocaParts>): Narrator {
  const model = once(load);
  const speakIt = async (text: string, speed: number): Promise<Speech> => speakTinyVoca(await model(), text, speed);
  return {
    id: tinyVocaId(backend),
    speak: speakIt,
    time: async (text, speed) => {
      const { samples, sampleRate, words } = await speakIt(text, speed);
      return { samples: samples.length, sampleRate, words };
    },
    onStatus: () => undefined,
  };
}
