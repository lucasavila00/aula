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
//    the model starts the sound of the first phoneme a few frames before the pad ends. The audio
//    ends `TRAIL` frames after the end of the last sound (or at the last pad, if that is sooner):
//    the frames after it are silent (issue #531). The pause that the batch's last mark calls for
//    (`pauseAfter`) follows each batch but the last.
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
import { batchesOf, isSound, pauseAfter, type Phonemize, type Speech, timesOfWords, tokenize } from "./tokens.ts";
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
 * first phoneme up to about 12 frames before the end of the pad, and a cut there
 * clicks. */
const LEAD = 16;
/** Frames of the first pad that hold the sound of the first phoneme (about 40 ms): the start of
 * the first word. The token lengths are one token late, so the first pad holds silence, then the
 * start of the first sound (aula-voice issue #70). */
const FIRST = 3;
/** Frames that stay after the end of the last sound of a call (200 ms, as `LEAD`). The token
 * lengths are one token late, so the frames of the last sound's token, of the final mark and of the
 * last pad are about 0.75 s of silence (issue #531). On 200 clips of aula-voice's validation set
 * (aula-voice issue #70), the sound of the pinned model falls below 40 dB under its loudest frame
 * within 16 frames of the end of its last sound in 99% of the clips, and below 60 dB within 13
 * frames in 95%. */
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

/** The batches of `words` (joined with one space), spoken and laid out end to end: the pieces,
 * the length of all of them, and the time of each word. Without `audio`, the model gives the
 * token lengths only. */
async function layout(parts: AulaVoiceParts, words: readonly string[], audio: boolean) {
  const text = words.join(" ");
  const batches = await batchesOf(parts.phonemize, text, MAX_TOKENS);
  if (!batches.length) throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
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
    throw new Error(`Nothing to say: ${JSON.stringify(text)} has no spoken sounds`);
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
    // The token lengths are one token late: the sound of token i + 1 of `padded` (phoneme i) is in
    // the frames of token i. The first phoneme starts `FIRST` frames before the first pad ends.
    const first = Math.max((edges[1] ?? 0) - FIRST * HOP, head);
    // The end of the last phoneme with a sound; `TRAIL` frames after it, the audio ends.
    const last = known.findLastIndex((phoneme) => !SILENT.has(phoneme));
    const end = edges.at(-2) ?? head;
    const tail = last < 0 ? end : Math.min(end, Math.max((edges[last + 1] ?? end) + TRAIL * HOP, head));
    known.forEach((phoneme, i) => {
      const start = Math.min(i === 0 ? first : (edges[i] ?? head), tail) - head + offset;
      const stop = Math.min(edges[i + 1] ?? tail, tail) - head + offset;
      timings.push({ phoneme, start: start / SAMPLE_RATE, end: stop / SAMPLE_RATE });
    });
    const pause = index < batches.length - 1 ? Math.floor(pauseAfter(batch) * SAMPLE_RATE) : 0;
    pieces.push({ audio: spoken.audio?.subarray(head, tail) ?? null, length: tail - head, pause });
    offset += tail - head + pause;
  }
  return { pieces, total: offset, words: await timesOfWords(parts.phonemize, words, timings) };
}

/** Speaks `words` (the words of a cue), and times each of them. */
export async function speakAulaVoice(parts: AulaVoiceParts, given: readonly string[]): Promise<Speech> {
  const { pieces, total, words } = await layout(parts, given, true);
  const samples = new Float32Array(total);
  let offset = 0;
  for (const piece of pieces) {
    if (piece.audio) samples.set(piece.audio, offset);
    offset += piece.length + piece.pause;
  }
  return { samples: limited(samples), sampleRate: SAMPLE_RATE, words };
}

/** The clock of `words`: the length of `speakAulaVoice`'s samples and its word times,
 * from the token lengths alone. */
export async function timeAulaVoice(parts: AulaVoiceParts, given: readonly string[]): Promise<Timing> {
  const { total, words } = await layout(parts, given, false);
  return { samples: total, sampleRate: SAMPLE_RATE, words };
}
