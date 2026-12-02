// The narrator interface: the one shape of every narrator of aula, in the CLI and in the web
// app. A narrator owns its whole pipeline (text, phonemes, model, pauses, word times), so a
// narrator of another model can share nothing with Kokoro.
//
// A narrator is a model and a voice. A backend is how that narrator runs, and each environment
// picks one. Only the backend's model call changes: the phonemizer, the batching, the pauses and
// the word times are this package's, so every backend of one narrator gives the same word times.
// - Kokoro v1.0 (`bf_emma`): MLX (in the CLI, on Apple Silicon), WebGPU, and the narration API of
//   `aula web`. Its `time` is the duration predictor (MLX in the CLI).
// - tiny-voca (M2): ONNX Runtime Web on WebAssembly, in the CLI and in the browser. Its
//   `time` is `speak` without the samples.

import type { WordTime } from "./align.ts";
import { type Infer, type Phonemize, type Speech, speak, type Voice } from "./kokoro.ts";
import { MODEL, REVISION, VOICE } from "./model.ts";
import { type Predict, time } from "./predict.ts";
import { speakTinyVoca, tinyVocaId, type TinyVocaParts } from "./tiny-voca.ts";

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

/** The id of Kokoro v1.0 (the pinned revision, the voice) on `backend`. */
export const kokoroId = (backend: string): string => `${MODEL}@${REVISION}/${VOICE}/${backend}`;

/** The id of the narrator of the `aula web` server, as the page sees it: the CLI's narrator of
 * that computer (Kokoro on MLX on Apple Silicon, else tiny-voca). */
export const SERVER_NARRATOR_ID = "aula-web/server";

/** What the shared Kokoro pipeline needs from a backend: the voice, the model call and the
 * phonemizer. */
export interface KokoroParts {
  voice: Voice;
  infer: Infer;
  phonemize: Phonemize;
}

/** What the clock of Kokoro needs: the voice, the duration predictor and the phonemizer. */
export interface PredictorParts {
  voice: Voice;
  predict: Predict;
  phonemize: Phonemize;
}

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

/** Kokoro on `backend`: the shared pipeline around the model call of `load`, and the clock of
 * the duration predictor of `predictor`. Each loads on its first text. A failed load (a
 * download, a runner) leaves nothing, so the next text tries again. */
export function kokoroNarrator(
  backend: string,
  load: () => Promise<KokoroParts>,
  predictor: () => Promise<PredictorParts>,
): Narrator {
  const model = once(load);
  const clock = once(predictor);
  return {
    id: kokoroId(backend),
    speak: async (text, speed) => {
      const { voice, infer, phonemize } = await model();
      return speak(voice, infer, phonemize, text, speed);
    },
    time: async (text, speed) => {
      const { voice, predict, phonemize } = await clock();
      return time(voice, predict, phonemize, text, speed);
    },
    onStatus: () => undefined,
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
