// The log-mel distance of two versions of the same speech of the narrator (at 24 kHz), and the levels that its model asks
// for.

import { fft } from "./fft.ts";

/** The gates of the log-mel distance (dB) of two versions of the same speech: its mean and its
 * 99th percentile over the frames. */
export const LOG_MEL_GATES = { mean: 0.1, p99: 0.25 } as const;

/** The window and the hop of the log-mel spectrum, and its bands. */
const MEL_WINDOW = 1024;
const MEL_HOP = 300;
/** The mel bands of a frame. */
const MEL_BANDS = 80;
const RATE = 24000;

/** The mel of a frequency (HTK), and back. */
const toMel = (hz: number): number => 2595 * Math.log10(1 + hz / 700);
const toHz = (mel: number): number => 700 * (10 ** (mel / 2595) - 1);

/** The triangular mel filters (HTK scale, 0 Hz to half the rate) on the bins of a window. */
function melFilters(rate: number, window: number): Float64Array[] {
  const edges = Array.from({ length: MEL_BANDS + 2 }, (_, i) => toHz((toMel(rate / 2) * i) / (MEL_BANDS + 1)));
  return Array.from({ length: MEL_BANDS }, (_band, band) => {
    const [low, mid, high] = [edges[band] ?? 0, edges[band + 1] ?? 0, edges[band + 2] ?? 0];
    return Float64Array.from({ length: window / 2 + 1 }, (_bin, k) => {
      const f = (k * rate) / window;
      return Math.max(0, Math.min((f - low) / (mid - low), (high - f) / (high - mid)));
    });
  });
}
const MEL_FILTERS = melFilters(RATE, MEL_WINDOW);

/** The log-mel bands (dB) of a power spectrum. */
const bands = (filters: readonly Float64Array[], power: Float64Array): Float64Array =>
  Float64Array.from(filters, (filter) => {
    let sum = 0;
    for (let k = 0; k < filter.length; k++) sum += (filter[k] ?? 0) * (power[k] ?? 0);
    return 10 * Math.log10(Math.max(sum, 1e-10));
  });

const MEL_HANN = Float64Array.from(
  { length: MEL_WINDOW },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / MEL_WINDOW),
);

/** The log-mel spectrum (dB) of each frame of `x`: Hann windows of `MEL_WINDOW` at `MEL_HOP`. */
function logMel(x: ArrayLike<number>): Float64Array[] {
  const re = new Float64Array(MEL_WINDOW);
  const im = new Float64Array(MEL_WINDOW);
  const power = new Float64Array(MEL_WINDOW / 2 + 1);
  const frames: Float64Array[] = [];
  for (let start = 0; start + MEL_WINDOW <= x.length; start += MEL_HOP) {
    for (let i = 0; i < MEL_WINDOW; i++) re[i] = (x[start + i] ?? 0) * (MEL_HANN[i] ?? 0);
    im.fill(0);
    fft(re, im);
    for (let k = 0; k <= MEL_WINDOW / 2; k++) {
      const r = re[k] ?? 0;
      const m = im[k] ?? 0;
      power[k] = r * r + m * m;
    }
    frames.push(bands(MEL_FILTERS, power));
  }
  return frames;
}

/** The power of a log magnitude, at the limit of the head. */
const power = (log: number): number => Math.exp(2 * Math.min(log, 6));

/** The log-mel levels (dB) of a `spectrum` of the model (`Engine::spectrum` of crates/aula-voice-tts), MEL_BANDS values for
 * each frame: the power of the voice and of the noise in each bin, with no phase. A frame of the model has `hop` samples and
 * 12.5 ms, and its window two times that. */
export function levels(spectrum: ArrayLike<number>, hop: number): Float32Array {
  const bins = hop + 1;
  const filters = melFilters(80 * hop, 2 * hop);
  const out = new Float32Array((spectrum.length / (3 * bins)) * MEL_BANDS);
  for (let t = 0; t < out.length / MEL_BANDS; t++) {
    const frame = Float64Array.from({ length: bins }, (_bin, k) => {
      const at = t * 3 * bins + k;
      return power(spectrum[at] ?? 0) + power(spectrum[at + 2 * bins] ?? 0);
    });
    out.set(bands(filters, frame), t * MEL_BANDS);
  }
  return out;
}

/** The mean and the 99th percentile over the frames of a distance (dB). */
interface Distance {
  mean: number;
  p99: number;
}

/** The distance of the audio `ours` from `reference`. */
export const logMelDifference = (ours: ArrayLike<number>, reference: ArrayLike<number>): Distance =>
  distance(logMel(ours), logMel(reference));

/** The mean difference (dB) over the mel bands of each frame, then its mean and its 99th
 * percentile over the frames. */
function distance(a: readonly Float64Array[], b: readonly Float64Array[]): Distance {
  const frames = a.map((frame, f) => frame.reduce((sum, v, i) => sum + Math.abs(v - (b[f]?.[i] ?? 0)), 0) / MEL_BANDS);
  const sorted = frames.toSorted((x, y) => x - y);
  return {
    mean: frames.reduce((sum, v) => sum + v, 0) / Math.max(frames.length, 1),
    p99: sorted[Math.min(sorted.length - 1, Math.floor(0.99 * sorted.length))] ?? 0,
  };
}
