// The distance of two versions of the same speech, and its limits.
import { LOG_MEL_GATES } from "./mel.ts";

/** The SNR (dB) of `ours` against `reference`. */
export function wholeSnr(ours: Float32Array, reference: Float32Array): number {
  let signal = 0;
  let error = 0;
  for (const [i, r] of reference.entries()) {
    signal += r * r;
    error += ((ours[i] ?? 0) - r) ** 2;
  }
  return 10 * Math.log10(signal / error);
}

/** The samples of one frame of the model (its hop). */
const HOP = 300;
/** A frame is silent when its reference energy is less than this part of the mean frame energy of
 * the call (-60 dB). The SNR of a silent frame is noise, so the median does not use it. */
const SILENT = 1e-6;

/** The median SNR (dB) of the frames of `ours` against `reference`, without the silent frames. */
export function medianFrameSnr(ours: Float32Array, reference: Float32Array): number {
  const frames = Math.floor(reference.length / HOP);
  const signal = new Float64Array(frames);
  const error = new Float64Array(frames);
  for (let i = 0; i < frames * HOP; i++) {
    const f = Math.floor(i / HOP);
    const r = reference[i] ?? 0;
    const e = (ours[i] ?? 0) - r;
    signal[f] = (signal[f] ?? 0) + r * r;
    error[f] = (error[f] ?? 0) + e * e;
  }
  const mean = signal.reduce((a, b) => a + b, 0) / Math.max(frames, 1);
  const snrs: number[] = [];
  for (let f = 0; f < frames; f++) {
    const s = signal[f] ?? 0;
    const e = error[f] ?? 0;
    if (s < SILENT * mean) continue;
    snrs.push(e === 0 ? Infinity : 10 * Math.log10(s / e));
  }
  if (snrs.length === 0) return Infinity;
  snrs.sort((a, b) => a - b);
  const mid = snrs.length >> 1;
  return snrs.length % 2 === 1 ? (snrs[mid] ?? 0) : ((snrs[mid - 1] ?? 0) + (snrs[mid] ?? 0)) / 2;
}

/** The limits of the native code against the WebAssembly. The equalizer of a voice can make a band very quiet, and there the
 * rounding is a larger part of the level: so the limit of the 99th percentile is higher than that of `LOG_MEL_GATES`. */
export const GATES = { medianFrameSnr: 30, wholeSnr: 25, logMelMean: LOG_MEL_GATES.mean, logMelP99: 0.35 };
