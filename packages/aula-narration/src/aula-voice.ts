// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.5M parameters, v0.2.10, head convnext-src)
// that gives a duration for each token. It owns its whole pipeline:
//
// 1. misaki's British G2P (in the engine: phonemize.ts) gives the phonemes of the text, and Kokoro's
//    token table (vocab.ts) gives their ids: the tokens of `aula tokens`, which the model was
//    trained on.
// 2. The phonemes are cut into batches of at most `MAX_TOKENS` at sentences first
//    (`splitPhonemes`). No training clip is longer than 15 s, so a batch is about that long.
// 3. One model call for each batch (aula's engine, aula-tts: `aula-voice-tts.ts`), with the pad
//    token 0 at both ends, gives its audio and the length of each token in frames of 300 samples.
// 4. The frames of the two pad tokens are cut, but the last `LEAD` frames of the first pad stay,
//    so that the cut is in silence before the first sound. The audio ends `TRAIL` frames after the
//    end of the last sound, in the silence of the last pad. The pause that the batch's last mark
//    calls for (`pauseAfter`) follows each batch but the last.
// 5. The token lengths give each phoneme a start and an end: the frames of its own token. The model
//    learned durations that put each token on its own sound (aula-voice issue #81): the first pad
//    holds the silence before the first sound, and the last pad the silence after the last sound.
//    Each given word, read alone, is aligned to these phonemes (`timesOfWords`), so each word gets
//    a start and an end.
//
// The narrator takes the words of a cue as the engine splits them (`ScriptCue.words`), joins them
// with one space, and phonemizes the whole cue in context. It splits no text: it gives the time of
// each given word, in order.
//
// The model has no noise input, so every run gives the same audio. `time` asks the engine for the
// token lengths only: it runs no vocoder, and its clock is the clock of `speak`.
//
// This module is pure: the caller passes in the model and the phonemizer (node.ts in Node, the
// narrator worker of the web app in the browser).

import type { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { phonemizeMany, phonemizeWithUnknowns } from "@beff/aula-core/text";

import type { PhonemeTime, WordTime } from "./align.ts";
import { keepVocab } from "./phonemize.ts";
import {
  type CuePhonemes,
  type FilteredCuePhonemes,
  getOrCompute,
  processRunStorage,
  type RunStorageCapability,
  runStorageCapabilities,
} from "./run-storage.ts";
import {
  batchesFromPhonemes,
  isSound,
  pauseAfter,
  type Phonemize,
  type Speech,
  spokenWords,
  timesOfWords,
  timesOfWordsFrom,
  tokenize,
} from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

export type { CuePhonemes, FilteredCuePhonemes } from "./run-storage.ts";

/** The Kokoro token symbols, for filtering cue phonemes the same way as `britishPhonemizer`. */
const KOKORO_SYMBOLS = new Set(KOKORO_VOCAB.keys());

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
}

/** Why `layout` / `tryTimeAulaVoice` refused a cue: no phonemes, or phonemes with no sound. */
export type NoSpokenKind = "no-phonemes" | "no-spoken";

/** A file of the pinned model: its name, its size and its SHA-256. */
export interface ModelFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.2.10";
const RELEASE_URL = `https://github.com/lucasavila00/aula-voice/releases/download/${AULA_VOICE_RELEASE}`;

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings.
 * The release also has an f16 file, but its audio is far from that of the float32 model (about
 * 20 dB SNR median), so aula uses the float32 file. */
export const AULA_VOICE_FILES = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "d8b994fbc1108e98b37ab960a0e53e019ec222b11d87ef2f639019955aadad33",
  },
  config: {
    path: "config.json",
    bytes: 2457,
    sha256: "0f99f6c12a90fb559b6680a5bd1af0e2862b281e7d1ab078931c37c07fd7667f",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file that aula makes from the raw model (`studentWeightFile` of avw.ts).
 * The conversion gives the same bytes on every machine, so its SHA-256 is pinned too: it is the
 * file that `studentWeightFile` makes from the release's `model.safetensors` and
 * `config.json`. All its tensors are float32. The public name carries the first 12 hex digits
 * of that SHA-256 (`aula site`, `aula web` and the page's early fetch), so a browser that still
 * holds an old copy for up to `max-age` never mixes it with a new app (#623). */
const AULA_VOICE_WEIGHTS_SHA256 = "8606a22ec0506d04bdcf63947c430b107362dbbe5e80066e27c931a888bfa528";
export const AULA_VOICE_WEIGHTS: ModelFile = {
  path: `aula-voice-${AULA_VOICE_WEIGHTS_SHA256.slice(0, 12)}.avw`,
  bytes: 34_099_216,
  sha256: AULA_VOICE_WEIGHTS_SHA256,
};

/** The path where `aula web` serves the weight file from the CLI's model cache. The page of
 * `aula web` fetches it there: the CLI's package has no copy of the file. */
export const SERVER_WEIGHTS_PATH = `/models/${AULA_VOICE_WEIGHTS.path}`;

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile): string => `${RELEASE_URL}/${file.path}`;

/** The voice of the narrator in the model's `voice` input: bf_emma, Kokoro's British female
 * voice. */
const VOICE = 0;

/** Audio samples per second, and samples per frame of a token length (fixed by the model). */
const SAMPLE_RATE = 24_000;
const HOP = 300;
/** Tokens of one model call: about 15 s of speech, the longest training clip. */
export const MAX_TOKENS = 250;
/** Frames of the first pad that stay before the speech of a call (200 ms). The model starts the
 * first sound where the first pad ends, but a few frames sooner in some calls, and a cut in the
 * sound clicks. */
const LEAD = 16;
/** Frames that stay after the end of the last sound of a call (200 ms, as `LEAD`): the decay of the
 * last sound, then silence. The last pad holds the pause after the call, about 0.7 s of silence
 * (issue #531). */
const TRAIL = 16;
/** Tokens with no sound of their own: the marks and the space. */
const SILENT = new Set(';:,.!?—…"()“” ');
/** The loudest sample. */
const PEAK = 0.99;

/** The model calls, for the token ids of one batch (with the pads): the length of each token in
 * frames, with or without the audio. The model always speaks at its normal speed (speed 1, in the
 * engine): another speed adds a vowel at the end of a short cue (issue #527). */
export interface AulaVoiceModel {
  speak(ids: readonly number[], voice: number): { audio: Float32Array; durations: ArrayLike<number> };
  durations(ids: readonly number[], voice: number): ArrayLike<number>;
}

/** What the pipeline needs: the model and the phonemizer (misaki). */
export interface AulaVoiceParts {
  model: AulaVoiceModel;
  phonemize: Phonemize;
}

/** `audio` scaled down so that no sample is louder than `PEAK`. */
function limited(audio: Float32Array): Float32Array {
  let loudest = 0;
  for (const sample of audio) loudest = Math.max(loudest, Math.abs(sample));
  if (loudest <= PEAK) return audio;
  const scale = PEAK / loudest;
  return audio.map((sample) => sample * scale);
}

/** One batch, spoken: its audio without the pads (null for `time`), and the pause after it, in
 * samples. */
interface Piece {
  audio: Float32Array | null;
  length: number;
  pause: number;
}

/** The G2P of `words` as one value for the notes of `aula check`: one pass for the cue, one alone
 * pass per word. */
function cuePhonemesOf(words: readonly string[]): CuePhonemes {
  const spoken = words.join(" ");
  const { phonemes, unknowns } = phonemizeWithUnknowns(spoken);
  return { spoken, phonemes, unknowns, alonePhonemes: phonemizeMany(words) };
}

function filteredCuePhonemes(cue: CuePhonemes): FilteredCuePhonemes {
  return {
    cue: keepVocab(cue.phonemes, KOKORO_SYMBOLS),
    alone: cue.alonePhonemes.map((phonemes) => keepVocab(phonemes, KOKORO_SYMBOLS)),
  };
}

/** Cue G2P for `words` through diy `runStorage`. Key is the cue spoken text (pure input). */
function cuePhonemesFor(capabilities: RunStorageCaps, words: readonly string[]): CuePhonemes {
  return getOrCompute(capabilities.runStorage.cuePhonemes, words.join(" "), () => cuePhonemesOf(words));
}

/** Filtered cue and alone phonemes for `words` through diy `runStorage`. Same spoken-text key. */
function filteredCueFor(capabilities: RunStorageCaps, words: readonly string[], cue: CuePhonemes): FilteredCuePhonemes {
  return getOrCompute(capabilities.runStorage.filteredCue, words.join(" "), () => filteredCuePhonemes(cue));
}

/** The successful layout of a cue. */
interface LaidOut {
  pieces: Piece[];
  total: number;
  words: WordTime[];
  /** The number of words of the phonemes that the model speaks (`spokenWords`). */
  spoken: number;
  cue?: CuePhonemes;
}

/** Throws the same error `speak` / `time` used for a cue the model cannot say. */
function throwNoSpoken(kind: NoSpokenKind, text: string): never {
  if (kind === "no-phonemes") throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  throw new Error(`Nothing to say: ${JSON.stringify(text)} has no spoken sounds`);
}

/** The batches of `words` (joined with one space), spoken and laid out end to end: the pieces,
 * the length of all of them, and the time of each word. Without `audio`, the model gives the
 * token lengths only. When `collectCue` is set, the layout asks diy `runStorage` for cue phonemes
 * and reuses those strings for the model batches and the word times. A cue with no phonemes or no
 * spoken sound is a `Left`; a batch whose phonemes are not in the token table still throws. */
async function layout(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  words: readonly string[],
  audio: boolean,
  collectCue: boolean,
): Promise<Either<NoSpokenKind, LaidOut>> {
  const text = words.join(" ");
  const cue = collectCue ? cuePhonemesFor(capabilities, words) : undefined;
  const filtered = cue === undefined ? undefined : filteredCueFor(capabilities, words, cue);
  const phonemes = filtered === undefined ? await parts.phonemize(text) : filtered.cue;
  const batches = batchesFromPhonemes(phonemes, MAX_TOKENS);
  if (!batches.length) return { _tag: "Left", left: "no-phonemes" };
  const tokenized = batches.map((batch) => {
    const { ids, known } = tokenize(KOKORO_VOCAB, batch);
    if (!ids.length) {
      throw new Error(
        `No phonemes of ${JSON.stringify(text)} (${JSON.stringify(batch)}) are in the model's token table`,
      );
    }
    return { batch, ids, known };
  });
  if (!tokenized.some(({ known }) => known.some(isSound))) {
    return { _tag: "Left", left: "no-spoken" };
  }
  const pieces: Piece[] = [];
  const timings: PhonemeTime[] = [];
  let offset = 0;
  for (const [index, { batch, ids, known }] of tokenized.entries()) {
    const padded = [0, ...ids, 0];
    const spoken = audio
      ? parts.model.speak(padded, VOICE)
      : { audio: null, durations: parts.model.durations(padded, VOICE) };
    // edges[i] is the first sample of token i of `padded`; the speech is from `LEAD` frames before
    // the end of the first pad to `TRAIL` frames after the end of the last sound (`tail`).
    const edges = [0];
    for (let i = 0; i < spoken.durations.length; i++) edges.push((edges[i] ?? 0) + Number(spoken.durations[i]) * HOP);
    const head = Math.max((edges[1] ?? 0) - LEAD * HOP, 0);
    // Phoneme i is token i + 1 of `padded`. The end of the last phoneme with a sound; `TRAIL`
    // frames after it, the audio ends (in the last pad).
    const last = known.findLastIndex((phoneme) => !SILENT.has(phoneme));
    const end = edges.at(-1) ?? head;
    const tail = last < 0 ? (edges.at(-2) ?? head) : Math.min(end, (edges[last + 2] ?? end) + TRAIL * HOP);
    known.forEach((phoneme, i) => {
      const start = Math.min(edges[i + 1] ?? head, tail) - head + offset;
      const stop = Math.min(edges[i + 2] ?? tail, tail) - head + offset;
      timings.push({ phoneme, start: start / SAMPLE_RATE, end: stop / SAMPLE_RATE });
    });
    const pause = index < batches.length - 1 ? Math.floor(pauseAfter(batch) * SAMPLE_RATE) : 0;
    pieces.push({ audio: spoken.audio?.subarray(head, tail) ?? null, length: tail - head, pause });
    offset += tail - head + pause;
  }
  const wordTimes =
    filtered === undefined
      ? await timesOfWords(parts.phonemize, words, timings)
      : timesOfWordsFrom(words, timings, filtered.alone);
  return {
    _tag: "Right",
    right: {
      pieces,
      total: offset,
      words: wordTimes,
      spoken: spokenWords(phonemes),
      ...(cue === undefined ? {} : { cue }),
    },
  };
}

/** Speaks `words` (the words of a cue), and times each of them. */
export async function speakAulaVoice(parts: AulaVoiceParts, given: readonly string[]): Promise<Speech> {
  const text = given.join(" ");
  const laid = await layout(unusedRunStorage(), parts, given, true, false);
  if (laid._tag === "Left") throwNoSpoken(laid.left, text);
  const { pieces, total, words, spoken } = laid.right;
  const samples = new Float32Array(total);
  let offset = 0;
  for (const piece of pieces) {
    if (piece.audio) samples.set(piece.audio, offset);
    offset += piece.length + piece.pause;
  }
  return { samples: limited(samples), sampleRate: SAMPLE_RATE, words, spoken };
}

/** The clock of `words` as an Either: `Left` when the cue has no phonemes or no spoken sound.
 * Builds the cue phonemes once when successful so `aula check` notes can take that value. Pass
 * diy `runStorage` so the same cue text can reuse pure G2P. The playback clock
 * (`timeAulaVoice`) does not collect them: seeks must stay on the model path only. */
export async function tryTimeAulaVoice(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  given: readonly string[],
): Promise<Either<NoSpokenKind, Timing>> {
  const laid = await layout(capabilities, parts, given, false, true);
  if (laid._tag === "Left") return laid;
  const { total, words, spoken, cue } = laid.right;
  return {
    _tag: "Right",
    right: { samples: total, sampleRate: SAMPLE_RATE, words, spoken, ...(cue === undefined ? {} : { cue }) },
  };
}

/** The clock of `words`: the length of `speakAulaVoice`'s samples and its word times,
 * from the token lengths alone. No cue phonemes: the web seek path uses this, and `aula check`
 * takes them from `tryTimeAulaVoice` instead. */
export async function timeAulaVoice(parts: AulaVoiceParts, given: readonly string[]): Promise<Timing> {
  const text = given.join(" ");
  const laid = await layout(unusedRunStorage(), parts, given, false, false);
  if (laid._tag === "Left") throwNoSpoken(laid.left, text);
  const { total, words, spoken } = laid.right;
  return { samples: total, sampleRate: SAMPLE_RATE, words, spoken };
}
