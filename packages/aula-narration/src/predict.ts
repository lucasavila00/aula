// The clock of Kokoro v1.0 with no audio: `speak` without the decoder. The duration predictor
// gives each token's length in frames; the phonemes, the batches, the pause between two batches
// and the word times are those of `speak` (kokoro.ts).
//
// Two steps of `speak` read the audio: the trim of the silence at the edges of a batch, and the
// longer pause after a mark. Here the pad tokens go, and the trim is a fixed part: the audio
// keeps `LEAD` seconds before the first phoneme, and a batch is `TRIM` seconds shorter than its
// phonemes. The pause after a mark is in the durations already: the model leaves a silence
// there that is as long as the pause, or longer. On the 94 cues of the real videos, the length
// of a cue is off from the audio by median 0.08 s, maximum 0.30 s.

import type { PhonemeTime } from "./align.ts";
import {
  batchesOf,
  pauseAfter,
  type Phonemize,
  SAMPLE_RATE,
  styleFor,
  timesOfWords,
  tokenize,
  type Voice,
} from "./kokoro.ts";
import type { Timing } from "./narrator.ts";

/** One run of Kokoro's duration predictor: the token ids (with the pad token 0 at both ends),
 * the style and the speed; each token's duration in frames. */
export type Predict = (ids: readonly number[], style: Float32Array, speed: number) => Promise<ArrayLike<number>>;

/** Seconds of one duration frame: Kokoro's decoder makes 600 samples of each frame. */
const FRAME = 600 / SAMPLE_RATE;
/** Durations are rounded to this part of a frame (2.5 ms). ONNX Runtime's floats differ in their
 * last bits between CPU types (by less than 0.0001 frame on the real videos): the rounding makes
 * the clock the same on each machine. */
const STEP = 0.1;
/** Seconds of the leading pad that the trim of a batch keeps before its first phoneme. */
const LEAD = 0.07;
/** Seconds that the trim of a batch cuts from the length of its phonemes, `LEAD` included. */
const TRIM = 0.35;

/** The length and the word times of `text` at `speed`, from the durations of `predict`. */
export async function time(
  voice: Voice,
  predict: Predict,
  phonemize: Phonemize,
  text: string,
  speed: number,
): Promise<Timing> {
  const batches = await batchesOf(phonemize, text);
  if (!batches.length) return { samples: 0, sampleRate: SAMPLE_RATE, words: [] };
  const timings: PhonemeTime[] = [];
  let offset = 0;
  for (const [index, batch] of batches.entries()) {
    const { ids, known } = tokenize(voice.vocab, batch);
    if (!ids.length) throw new Error(`No phonemes of ${JSON.stringify(batch)} are in the model vocabulary`);
    const durations = await predict([0, ...ids, 0], styleFor(voice.styles, ids.length), speed);
    // Without the pads, token i + 1 is phoneme i.
    const seconds = known.map((_, i) => Math.round(Number(durations[i + 1]) / STEP) * STEP * FRAME);
    const length = Math.max(0, seconds.reduce((sum, s) => sum + s, 0) - TRIM);
    const at = (s: number): number => offset + Math.min(s, length);
    let start = LEAD;
    known.forEach((phoneme, i) => {
      const end = start + (seconds[i] ?? 0);
      timings.push({ phoneme, start: at(start), end: at(end) });
      start = end;
    });
    offset += length + (index < batches.length - 1 ? pauseAfter(batch) : 0);
  }
  return {
    samples: Math.round(offset * SAMPLE_RATE),
    sampleRate: SAMPLE_RATE,
    words: await timesOfWords(phonemize, text, timings),
  };
}
