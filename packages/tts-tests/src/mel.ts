// The log-mel distance of two signals of the narrator (24 kHz): the gate of a voice whose
// waveform drifts in phase while its spectrum stays the same.

import { fft } from "./fft.ts";

/** The gates of the log-mel distance (dB) of two versions of the same speech: its mean and its
 * 99th percentile over the frames. */
export const LOG_MEL_GATES = { mean: 0.1, p99: 0.25 } as const;

/** The window and the hop of the log-mel spectrum, and its bands. */
const MEL_WINDOW = 1024;
const MEL_HOP = 300;
const MEL_BANDS = 80;
const RATE = 24000;

/** The mel of a frequency (HTK), and back. */
const toMel = (hz: number): number => 2595 * Math.log10(1 + hz / 700);
const toHz = (mel: number): number => 700 * (10 ** (mel / 2595) - 1);

/** The triangular mel filters (HTK scale, 0 Hz to half the rate) on the bins of `MEL_WINDOW`. */
function melFilters(): Float64Array[] {
  const edges = Array.from({ length: MEL_BANDS + 2 }, (_, i) => toHz((toMel(RATE / 2) * i) / (MEL_BANDS + 1)));
  return Array.from({ length: MEL_BANDS }, (_band, band) => {
    const [low, mid, high] = [edges[band] ?? 0, edges[band + 1] ?? 0, edges[band + 2] ?? 0];
    return Float64Array.from({ length: MEL_WINDOW / 2 + 1 }, (_bin, k) => {
      const f = (k * RATE) / MEL_WINDOW;
      return Math.max(0, Math.min((f - low) / (mid - low), (high - f) / (high - mid)));
    });
  });
}
const MEL_FILTERS = melFilters();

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
    const frame = new Float64Array(MEL_BANDS);
    for (let band = 0; band < MEL_BANDS; band++) {
      const filter = MEL_FILTERS[band];
      if (filter == null) continue;
      let sum = 0;
      for (let k = 0; k < filter.length; k++) sum += (filter[k] ?? 0) * (power[k] ?? 0);
      frame[band] = 10 * Math.log10(Math.max(sum, 1e-10));
    }
    frames.push(frame);
  }
  return frames;
}

/** The mean difference (dB) over the mel bands of each frame of `ours` against `reference`: its
 * mean and its 99th percentile over the frames. */
export function logMelDifference(ours: ArrayLike<number>, reference: ArrayLike<number>): { mean: number; p99: number } {
  const [a, b] = [logMel(ours), logMel(reference)];
  const frames = a.map((frame, f) => frame.reduce((sum, v, i) => sum + Math.abs(v - (b[f]?.[i] ?? 0)), 0) / MEL_BANDS);
  const sorted = frames.toSorted((x, y) => x - y);
  return {
    mean: frames.reduce((sum, v) => sum + v, 0) / Math.max(frames.length, 1),
    p99: sorted[Math.min(sorted.length - 1, Math.floor(0.99 * sorted.length))] ?? 0,
  };
}
