// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.5M parameters, v0.2.13, head convnext-src)
// that gives a duration for each token. It owns its whole pipeline:
//
// 1. misaki's British G2P (in the engine: phonemize.ts) gives the phonemes of the text, and Kokoro's
//    token table (vocab.ts) gives their ids: the tokens of `aula tokens`, which the model was
//    trained on.
// 2. The phonemes are cut into batches of at most `MAX_TOKENS` at sentences first
//    (`splitPhonemes`). No training clip is longer than 15 s, so a batch is about that long.
// 3. One model call for each batch (aula's engine, aula-tts: `aula-voice-tts.ts`), with the pad
//    token 0 at both ends, gives its audio and the length of each token in frames of 300 samples.
// 4. The token lengths give each phoneme a start and an end: the frames of its own token. The model
//    learned durations that put each token on its own sound (aula-voice issue #81): the first pad
//    holds the silence before the first sound, and the last pad the silence after the last sound.
//    Each given word, read alone, is aligned to these phonemes (`timesOfWords`), so each word gets
//    a start and an end. The pause that the batch's last mark calls for (`pauseAfter`) follows each
//    batch but the last.
// 5. The pace of the cue (pace.ts, #1009): each sentence is cut from the start of its first sound
//    token to `TAIL` after the end of its last sound token, and the sentences go one after the
//    other with the set pause between them. The pads are not in the speech. On the 134 calls of
//    projects/ (#1009), the sound (above -40 dBFS) starts from 70 ms before to 35 ms after its
//    first sound token (the median is 11 ms after), and ends from 120 ms before to 170 ms after
//    its last sound token (the median is 40 ms after). The fade at each cut (`cutSpans`) keeps a
//    cut in the sound from a click.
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
import type { AssetFile } from "./assets.ts";
import { cutSpans, type Pace, placeSpans, placeWords, type Span, spansOfWords } from "./pace.ts";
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
/** Samples that stay after the end of the last sound token of a sentence (40 ms): the decay of
 * its sound (#1009). */
const TAIL = 960;
/** Tokens with no sound of their own: the marks and the space. */
const SILENT = new Set(';:,.!?—…"()“” ');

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
  /** The batches, one after the other: the raw audio. */
  pieces: Piece[];
  /** The sound of each sentence in the raw audio, and its place in the paced audio. */
  spans: Span[];
  at: number[];
  /** The samples of the paced audio. */
  total: number;
  /** The time of each word in the paced audio. */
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
 * the span of each sentence of `pace` and its place, the length of the paced audio, and the time
 * of each word in it. Without `audio`, the model gives the token lengths only. When `collectCue` is set, the layout asks diy `runStorage` for cue phonemes
 * and reuses those strings for the model batches and the word times. A cue with no phonemes or no
 * spoken sound is a `Left`; a batch whose phonemes are not in the token table still throws. */
async function layout(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  words: readonly string[],
  pace: Pace,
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
    // edges[i] is the first sample of token i of `padded`; the batch is from the end of the first
    // pad to `TAIL` after the end of its last sound (`tail`), in the last pad.
    const edges = [0];
    for (let i = 0; i < spoken.durations.length; i++) edges.push((edges[i] ?? 0) + Number(spoken.durations[i]) * HOP);
    const head = edges[1] ?? 0;
    // Phoneme i is token i + 1 of `padded`.
    const last = known.findLastIndex((phoneme) => !SILENT.has(phoneme));
    const end = edges.at(-1) ?? head;
    const tail = last < 0 ? (edges.at(-2) ?? head) : Math.min(end, (edges[last + 2] ?? end) + TAIL);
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
  const sounds = timings.filter((timing) => isSound(timing.phoneme));
  const spans = spansOfWords(wordTimes, pace.sentences, sounds, SAMPLE_RATE, TAIL, offset);
  const { at, length } = placeSpans(spans, Math.round(pace.sentencePause * SAMPLE_RATE));
  return {
    _tag: "Right",
    right: {
      pieces,
      spans,
      at,
      total: length,
      words: placeWords(wordTimes, pace.sentences, spans, at, SAMPLE_RATE),
      spoken: spokenWords(phonemes),
      ...(cue === undefined ? {} : { cue }),
    },
  };
}

/** Speaks `words` (the words of a cue) at the pace `pace`, and times each of them. */
export async function speakAulaVoice(parts: AulaVoiceParts, given: readonly string[], pace: Pace): Promise<Speech> {
  const text = given.join(" ");
  const laid = await layout(unusedRunStorage(), parts, given, pace, true, false);
  if (laid._tag === "Left") throwNoSpoken(laid.left, text);
  const { pieces, spans, at, total, words, spoken } = laid.right;
  const raw = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length + piece.pause, 0));
  let offset = 0;
  for (const piece of pieces) {
    if (piece.audio) raw.set(piece.audio, offset);
    offset += piece.length + piece.pause;
  }
  return { samples: cutSpans(raw, SAMPLE_RATE, spans, at, total), sampleRate: SAMPLE_RATE, words, spoken };
}

/** The clock of `words` as an Either: `Left` when the cue has no phonemes or no spoken sound.
 * Builds the cue phonemes once when successful so `aula check` notes can take that value. Pass
 * diy `runStorage` so the same cue text can reuse pure G2P. The playback clock
 * (`timeAulaVoice`) does not collect them: seeks must stay on the model path only. */
export async function tryTimeAulaVoice(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  given: readonly string[],
  pace: Pace,
): Promise<Either<NoSpokenKind, Timing>> {
  const laid = await layout(capabilities, parts, given, pace, false, true);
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
export async function timeAulaVoice(parts: AulaVoiceParts, given: readonly string[], pace: Pace): Promise<Timing> {
  const text = given.join(" ");
  const laid = await layout(unusedRunStorage(), parts, given, pace, false, false);
  if (laid._tag === "Left") throwNoSpoken(laid.left, text);
  const { total, words, spoken } = laid.right;
  return { samples: total, sampleRate: SAMPLE_RATE, words, spoken };
}
