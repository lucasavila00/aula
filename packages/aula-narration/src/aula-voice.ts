// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.5M parameters, v0.2.13, head convnext-src)
// that gives a duration for each token. It owns its whole pipeline:
//
// 1. misaki's British G2P (in the engine: phonemize.ts) gives the phonemes of the text, and Kokoro's
//    token table (vocab.ts) gives their ids: the tokens of `aula tokens`, which the model was
//    trained on.
// 2. Each sentence of the cue (`SentencePace.sentences`) is phonemized alone and cut into batches of at most
//    `MAX_TOKENS`, at clauses first (`splitPhonemes`). No training clip is longer than 15 s, so a
//    batch is about that long.
// 3. One model call for each batch (aula's engine, aula-tts: `aula-voice-tts.ts`), with the pad
//    token 0 at both ends, gives its audio and the length of each token in frames of 300 samples.
//    The calls of a sentence go one after the other, with their pads.
// 4. The token lengths give each phoneme a start and an end: the frames of its own token. The model
//    learned durations that put each token on its own sound (aula-voice issue #81). Each given
//    word, read alone, is aligned to these phonemes (`timesOfWords`), so each word gets a start and
//    an end. These times are for the captions only.
// 5. The audio of each sentence goes to the one path of every voice (`pacedSpeech` of pace.ts): it
//    is cut to its sound (the -40 dBFS level scan) with a fixed margin on each side, and the
//    sentences go one after the other with the set pause between them. Phonon does the same, so
//    the pauses are the same for each voice.
//
// The narrator takes the words of a cue as the engine splits them (`ScriptCue.words`), joins the
// words of each sentence with one space, and phonemizes each sentence in context. It gives the
// time of each given word, in order.
//
// The model has no noise input, so every run gives the same audio. The clock of a cue (`time`) is
// read from its speech, as for each voice (`speechNarrator` of speech-narrator.ts).
//
// This module is pure: the caller passes in the model and the phonemizer (node.ts in Node, the
// narrator worker of the web app in the browser).

import type { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { phonemizeMany, phonemizeWithUnknowns } from "@beff/aula-core/text";

import type { PhonemeTime, WordTime } from "./align.ts";
import type { AssetFile } from "./assets.ts";
import { type SentencePace, pacedSpeech, sentenceRanges } from "./pace.ts";
import {
  type CuePhonemes,
  getOrCompute,
  processRunStorage,
  type RunStorageCapability,
  runStorageCapabilities,
} from "./run-storage.ts";
import {
  batchesFromPhonemes,
  isSound,
  type Phonemize,
  type Speech,
  spokenWords,
  timesOfWords,
  tokenize,
} from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

export type { CuePhonemes } from "./run-storage.ts";

/** Diy bag for per-run storage. Top-level alias for the diy analyzer. */
type RunStorageCaps = Capabilities<RunStorageCapability>;

/** Diy bag for paths that do not collect cue phonemes (still the process store; they write nothing). */
function unusedRunStorage(): RunStorageCaps {
  return runStorageCapabilities(processRunStorage);
}

/** The clock of one cue with no audio: the length of its speech, in samples at `sampleRate`,
 * and the time of each of its words, or null for an estimate with no word times. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words: WordTime[] | null;
  /** The number of words that the narrator speaks (`spokenWords` of the phonemes of the cue):
   * a number is its words. None for an estimate. */
  spoken?: number;
  /** The G2P of this cue when `tryTime` built it: the notes of `aula check` take this value. */
  cue?: CuePhonemes;
  /** The start of the samples of each sentence (`Speech.sentences`). Null for an estimate. */
  sentences: number[] | null;
}

/** Why `layout` / `tryTimeAulaVoice` refused a cue: no phonemes, or phonemes with no sound. */
export type NoSpokenKind = "no-phonemes" | "no-spoken";

/** A file of the pinned model: its name, its size and its SHA-256. */
export type ModelFile = AssetFile;

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.2.13";
const RELEASE_URL = `https://github.com/lucasavila00/aula-voice/releases/download/${AULA_VOICE_RELEASE}`;

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings.
 * The release also has an f16 file, but its audio is far from that of the float32 model (about
 * 20 dB SNR median), so aula uses the float32 file. */
export const AULA_VOICE_FILES = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "5cd8dfa5950c5224dc0cf44ee6563ec51f4b82fb91460563182ef6412b7f8a5f",
  },
  config: {
    path: "config.json",
    bytes: 2319,
    sha256: "aafcc3885a3679c9c2de5530cca3af5407492bc77ef29b81e0ccf655097ce01a",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file that is made from the raw model (`studentWeightFile` of avw.ts).
 * The conversion gives the same bytes on every machine, so its SHA-256 is pinned:
 * tts-tests/test/release.test.ts makes the file from the release's `model.safetensors` and
 * `config.json` and checks it. All its tensors are float32. The CLI and the page download this
 * file from `AULA_VOICE_HOST` (#956). */
export const AULA_VOICE_WEIGHTS: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "62dc1918e2c0124c673400985ff139ae98705583cc57f2b019b0cdd62c4c042f",
};

/** The host of aula-voice's weight file: the GitHub Pages site of aula-voice. Its workflow
 * downloads the file from the release `models-avw-62dc1918` and checks it. */
export const AULA_VOICE_HOST = "https://lucasavila00.github.io/aula-voice/models/aula-voice/";

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile): string => `${RELEASE_URL}/${file.path}`;

/** The voice of the narrator in the model's `voice` input: bf_emma, Kokoro's British female
 * voice. */
const VOICE = 0;

/** The language of the narrator's speech (the voice `bf_emma` and the British G2P of
 * `phonemize.ts`), as a BCP 47 tag. This is the one source of truth for the narration language:
 * `aula export` writes it (mapped to ISO 639-2) on the subtitle track of the MP4. A narrator in
 * another language sets its own tag here. */
export const NARRATION_LANGUAGE = "en-GB";

/** Audio samples per second, and samples per frame of a token length (fixed by the model). */
const SAMPLE_RATE = 24_000;
const HOP = 300;
/** Tokens of one model call: about 15 s of speech, the longest training clip. */
export const MAX_TOKENS = 250;

/** The model call, for the token ids of one batch (with the pads): its audio and the length of each
 * token in frames. The model always speaks at its normal speed (speed 1, in the
 * engine): another speed adds a vowel at the end of a short cue (issue #527). */
export interface AulaVoiceModel {
  speak(ids: readonly number[], voice: number): { audio: Float32Array; durations: ArrayLike<number> };
}

/** What the pipeline needs: the model and the phonemizer (misaki). */
export interface AulaVoiceParts {
  model: AulaVoiceModel;
  phonemize: Phonemize;
}

/** The G2P of `words` as one value for the notes of `aula check`: one pass for the cue, one alone
 * pass per word. */
function cuePhonemesOf(words: readonly string[]): CuePhonemes {
  const spoken = words.join(" ");
  const { phonemes, unknowns } = phonemizeWithUnknowns(spoken);
  return { spoken, phonemes, unknowns, alonePhonemes: phonemizeMany(words) };
}

/** Cue G2P for `words` through diy `runStorage`. Key is the cue spoken text (pure input). */
function cuePhonemesFor(capabilities: RunStorageCaps, words: readonly string[]): CuePhonemes {
  return getOrCompute(capabilities.runStorage.cuePhonemes, words.join(" "), () => cuePhonemesOf(words));
}

/** The successful layout of a cue. */
interface LaidOut {
  /** The paced audio. */
  samples: Float32Array<ArrayBuffer>;
  /** The time of each word in it. */
  words: WordTime[];
  /** The number of words of the phonemes that the model speaks (`spokenWords`). */
  spoken: number;
  /** The start of the samples of each sentence in seconds (`Speech.sentences`). */
  sentences: number[];
  cue?: CuePhonemes;
}

/** Throws the same error `speak` / `time` used for a cue the model cannot say. */
function throwNoSpoken(kind: NoSpokenKind, text: string): never {
  if (kind === "no-phonemes") throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  throw new Error(`Nothing to say: ${JSON.stringify(text)} has no spoken sounds`);
}

/** The speech of `words` at the pace `pace`: each sentence (`sentenceRanges`) is phonemized in
 * its own pass and spoken in its own calls (batches of at most `MAX_TOKENS`, whole, one after the
 * other), its words are timed from its token lengths, and `pacedSpeech` joins the sentences. When
 * `collectCue` is set, the layout also asks diy `runStorage` for the cue phonemes, for the notes of
 * `aula check`. A cue with no phonemes or no spoken sound is a `Left`; a batch whose phonemes are
 * not in the token table still throws. */
async function layout(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  words: readonly string[],
  pace: SentencePace,
  collectCue: boolean,
): Promise<Either<NoSpokenKind, LaidOut>> {
  const text = words.join(" ");
  const cue = collectCue ? cuePhonemesFor(capabilities, words) : undefined;
  const ranges = words.length ? sentenceRanges(pace.sentences, words.length) : [];
  const sentences = await Promise.all(
    ranges.map(async ([first, end]) => {
      const own = words.slice(first, end);
      const phonemes = await parts.phonemize(own.join(" "));
      const batches = batchesFromPhonemes(phonemes, MAX_TOKENS).map((batch) => {
        const { ids, known } = tokenize(KOKORO_VOCAB, batch);
        if (!ids.length) {
          throw new Error(
            `No phonemes of ${JSON.stringify(text)} (${JSON.stringify(batch)}) are in the model's token table`,
          );
        }
        return { ids, known };
      });
      return { own, phonemes, batches };
    }),
  );
  if (!sentences.some(({ batches }) => batches.length)) return { _tag: "Left", left: "no-phonemes" };
  if (!sentences.some(({ batches }) => batches.some(({ known }) => known.some(isSound)))) {
    return { _tag: "Left", left: "no-spoken" };
  }
  const sounds: Float32Array[] = [];
  const times: WordTime[][] = [];
  for (const { own, batches } of sentences) {
    const calls: Float32Array[] = [];
    const timings: PhonemeTime[] = [];
    let offset = 0;
    for (const { ids, known } of batches) {
      const spoken = parts.model.speak([0, ...ids, 0], VOICE);
      // The first sample of each token of the call; phoneme i is token i + 1 (after the first pad).
      let edge = (spoken.durations[0] ?? 0) * HOP;
      known.forEach((phoneme, i) => {
        const next = edge + (spoken.durations[i + 1] ?? 0) * HOP;
        timings.push({ phoneme, start: (offset + edge) / SAMPLE_RATE, end: (offset + next) / SAMPLE_RATE });
        edge = next;
      });
      calls.push(spoken.audio);
      offset += spoken.audio.length;
    }
    const sound = new Float32Array(offset);
    let at = 0;
    for (const call of calls) {
      sound.set(call, at);
      at += call.length;
    }
    sounds.push(sound);
    times.push(await timesOfWords(parts.phonemize, own, timings));
  }
  const paced = pacedSpeech(
    sounds,
    SAMPLE_RATE,
    pace.sentencePause,
    sentences.map(({ own }) => own.join(" ")),
    times,
  );
  return {
    _tag: "Right",
    right: {
      samples: paced.samples,
      words: paced.words ?? [],
      sentences: paced.begins.map((begin) => begin / SAMPLE_RATE),
      spoken: sentences.reduce((sum, { phonemes }) => sum + spokenWords(phonemes), 0),
      ...(cue === undefined ? {} : { cue }),
    },
  };
}

/** Speaks `words` (the words of a cue) at the pace `pace`, and times each of them. */
export async function speakAulaVoice(
  parts: AulaVoiceParts,
  given: readonly string[],
  pace: SentencePace,
): Promise<Speech> {
  const laid = await layout(unusedRunStorage(), parts, given, pace, false);
  if (laid._tag === "Left") throwNoSpoken(laid.left, given.join(" "));
  const { samples, words, spoken, sentences } = laid.right;
  return { samples, sampleRate: SAMPLE_RATE, words, spoken, sentences };
}

/** The clock of `words` as an Either: `Left` when the cue has no phonemes or no spoken sound. It
 * makes the speech: the clock is read from the audio. Builds the cue phonemes once when successful
 * so `aula check` notes can take that value. Pass diy `runStorage` so the same cue text can reuse
 * pure G2P. */
export async function tryTimeAulaVoice(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  given: readonly string[],
  pace: SentencePace,
): Promise<Either<NoSpokenKind, Timing>> {
  const laid = await layout(capabilities, parts, given, pace, true);
  if (laid._tag === "Left") return laid;
  const { samples, words, spoken, cue, sentences } = laid.right;
  return {
    _tag: "Right",
    right: {
      samples: samples.length,
      sampleRate: SAMPLE_RATE,
      words,
      spoken,
      sentences,
      ...(cue === undefined ? {} : { cue }),
    },
  };
}
