// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.4M parameters) that gives a duration for
// each token. It owns its whole pipeline:
//
// 1. misaki's British G2P (in the engine: phonemize.ts) gives the phonemes of the text, and Kokoro's
//    token table (vocab.ts) gives their ids: the tokens of `aula tokens`, which the model was
//    trained on.
// 2. The phonemes are cut into batches of at most `MAX_TOKENS` at sentences first
//    (`splitPhonemes`). No training clip is longer than 15 s, so a batch is about that long.
// 3. One model call for each batch (aula's engine, aula-tts: `aula-voice-tts.ts`), with the pad
//    token 0 at both ends, gives its audio and the length of each token in frames of 300 samples.
// 4. The frames of the two pad tokens are cut, but the last `LEAD` frames of the first pad stay:
//    the model starts the sound of the first phoneme a few frames before the pad ends. The pause
//    that the batch's last mark calls for (`pauseAfter`) follows each batch but the last.
// 5. The token lengths give each phoneme a start and an end. They are one token late (Kokoro's
//    are, and the model learned them): the frames of a token hold the sound of the next token. So
//    a phoneme gets the frames of the token before it, and the first phoneme the last `FIRST`
//    frames of the first pad (aula-voice issue #70). Each given word, read alone, is aligned to
//    these phonemes (`timesOfWords`), so each word gets a start and an end.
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

import type { PhonemeTime, WordTime } from "./align.ts";
import { batchesOf, pauseAfter, type Phonemize, type Speech, timesOfWords, tokenize } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** The clock of one cue with no audio: the length of its speech, in samples at `sampleRate`,
 * and the time of each of its words, or null for an estimate with no word times. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words: WordTime[] | null;
}

/** A file of the pinned model: its name, its size and its SHA-256. */
export interface ModelFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.1.3";
const RELEASE_URL = `https://github.com/lucasavila00/aula-voice/releases/download/${AULA_VOICE_RELEASE}`;

/** The raw model of the release: the float32 weights by their PyTorch names, and the settings. */
export const AULA_VOICE_FILES = {
  model: {
    path: "model.safetensors",
    bytes: 33_489_768,
    sha256: "122b3602c825f3ae23e23d44239da3641d14fb83bedec230f8e23952836b9e20",
  },
  config: {
    path: "config.json",
    bytes: 2346,
    sha256: "e71a54f3a27ca153fd2cea9470395889cbc86cd6d66476ffbcf3918087443c6d",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file that aula makes from the raw model (`studentWeightFile` of avw.ts).
 * The conversion gives the same bytes on every machine, so its SHA-256 is pinned too: it is the
 * file that `studentWeightFile` makes from the release's `model.safetensors` and `config.json`. */
export const AULA_VOICE_WEIGHTS: ModelFile = {
  path: "aula-voice.avw",
  bytes: 33_478_208,
  sha256: "7a6039017a2783f7f3954a3531148e761b683807ebd3bb1436505f72379e81a1",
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
/** Frames of the first pad that stay before the speech of a call (200 ms): the model starts the
 * first phoneme up to about 12 frames before the end of the pad (at speed 0.9), and a cut there
 * clicks. */
const LEAD = 16;
/** Frames of the first pad that hold the sound of the first phoneme (about 40 ms): the start of
 * the first word. The token lengths are one token late, so the first pad holds silence, then the
 * start of the first sound (aula-voice issue #70). */
const FIRST = 3;
/** The loudest sample. */
const PEAK = 0.99;

/** The model calls, for the token ids of one batch (with the pads) and the speed: the length of
 * each token in frames, with or without the audio. */
export interface AulaVoiceModel {
  speak(ids: readonly number[], voice: number, speed: number): { audio: Float32Array; durations: ArrayLike<number> };
  durations(ids: readonly number[], voice: number, speed: number): ArrayLike<number>;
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

/** The batches of `words` (joined with one space), spoken and laid out end to end: the pieces,
 * the length of all of them, and the time of each word. Without `audio`, the model gives the
 * token lengths only. */
async function layout(parts: AulaVoiceParts, words: readonly string[], speed: number, audio: boolean) {
  const text = words.join(" ");
  const batches = await batchesOf(parts.phonemize, text, MAX_TOKENS);
  if (!batches.length) throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  const pieces: Piece[] = [];
  const timings: PhonemeTime[] = [];
  let offset = 0;
  for (const [index, batch] of batches.entries()) {
    const { ids, known } = tokenize(KOKORO_VOCAB, batch);
    if (!ids.length) throw new Error(`No phonemes of ${JSON.stringify(batch)} are in the model's token table`);
    const padded = [0, ...ids, 0];
    const spoken = audio
      ? parts.model.speak(padded, VOICE, speed)
      : { audio: null, durations: parts.model.durations(padded, VOICE, speed) };
    // edges[i] is the first sample of token i of `padded`; the speech is from `LEAD` frames before
    // the end of the first pad to the start of the last pad.
    const edges = [0];
    for (let i = 0; i < spoken.durations.length; i++) edges.push((edges[i] ?? 0) + Number(spoken.durations[i]) * HOP);
    const head = Math.max((edges[1] ?? 0) - LEAD * HOP, 0);
    const tail = edges.at(-2) ?? head;
    // The token lengths are one token late: the sound of token i + 1 of `padded` (phoneme i) is in
    // the frames of token i. The first phoneme starts `FIRST` frames before the first pad ends.
    const first = Math.max((edges[1] ?? 0) - FIRST * HOP, head);
    known.forEach((phoneme, i) => {
      const start = (i === 0 ? first : (edges[i] ?? head)) - head + offset;
      const end = (edges[i + 1] ?? tail) - head + offset;
      timings.push({ phoneme, start: start / SAMPLE_RATE, end: end / SAMPLE_RATE });
    });
    const pause = index < batches.length - 1 ? Math.floor(pauseAfter(batch) * SAMPLE_RATE) : 0;
    pieces.push({ audio: spoken.audio?.subarray(head, tail) ?? null, length: tail - head, pause });
    offset += tail - head + pause;
  }
  return { pieces, total: offset, words: await timesOfWords(parts.phonemize, words, timings) };
}

/** Speaks `words` (the words of a cue) at `speed`, and times each of them. */
export async function speakAulaVoice(parts: AulaVoiceParts, given: readonly string[], speed: number): Promise<Speech> {
  const { pieces, total, words } = await layout(parts, given, speed, true);
  const samples = new Float32Array(total);
  let offset = 0;
  for (const piece of pieces) {
    if (piece.audio) samples.set(piece.audio, offset);
    offset += piece.length + piece.pause;
  }
  return { samples: limited(samples), sampleRate: SAMPLE_RATE, words };
}

/** The clock of `words` at `speed`: the length of `speakAulaVoice`'s samples and its word times,
 * from the token lengths alone. */
export async function timeAulaVoice(parts: AulaVoiceParts, given: readonly string[], speed: number): Promise<Timing> {
  const { total, words } = await layout(parts, given, speed, false);
  return { samples: total, sampleRate: SAMPLE_RATE, words };
}
