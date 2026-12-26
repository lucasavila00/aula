// Shared parts of the narrator engine tests: random weight files, seeded random numbers,
// and byte comparisons of float32 arrays.
import { createHash } from "node:crypto";
import { tensorNames } from "./format.ts";
import { LOG_MEL_GATES } from "./mel.ts";

/** A seeded generator of floats in [-0.5, 0.5) (a linear congruential generator). */
function random(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 4294967296 - 0.5);
}

/** A seeded generator of integers in [0, n). */
export function integers(seed: number): (n: number) => number {
  const next = random(seed);
  return (n) => Math.min(n - 1, Math.floor((next() + 0.5) * n));
}

/** The shape of a tensor of a weight file, from its name. */
function shapeOf(name: string, vocab: number, voices: number): number[] {
  const C = 192;
  const F = 128;
  const rules: [RegExp, number[]][] = [
    [/duration_flow\.curves\.weight$/, [1, F]],
    [/duration_flow\.out\.weight$/, [F, 1]],
    [/duration_flow\.(out\.bias|mean|scale)$/, [1]],
    [/_flow\.states\.weight$/, [C, F]],
    [/_flow\.curves\.weight$/, [3, F]],
    [/_flow\.time1\.weight$/, [64, F]],
    [/_flow\.time2\.weight$/, [F, 4 * F]],
    [/_flow\.time2\.bias$/, [4 * F]],
    [/_flow\..*qkv\.weight$/, [F, 3 * F]],
    [/_flow\..*qkv\.bias$/, [3 * F]],
    [/_flow\..*attention\.out\.weight$/, [F, F]],
    [/_flow\..*depthwise\.weight$/, [7, F]],
    [/_flow\..*expand\.weight$/, [F, 384]],
    [/_flow\..*expand\.bias$/, [384]],
    [/_flow\..*project\.weight$/, [384, F]],
    [/_flow\..*\.time$/, [F, 4]],
    [/_flow\.out\.weight$/, [F, 3]],
    [/_flow\.(out\.bias|mean|scale)$/, [3]],
    [/_flow\./, [F]],
    [/^model\.tokens\.weight$/, [vocab, C]],
    [/voices\.weight$/, [voices, C]],
    [/qkv\.weight$/, [C, 3 * C]],
    [/qkv\.bias$/, [3 * C]],
    [/attention\.out\.weight$/, [C, C]],
    [/head\.blocks\.\d+\.depthwise\.weight$/, [7, 256]],
    [/head\.blocks\.\d+\.expand\.weight$/, [256, 768]],
    [/head\.blocks\.\d+\.expand\.bias$/, [768]],
    [/head\.blocks\.\d+\.project\.weight$/, [768, 256]],
    [/^model\.head\.(blocks\.\d+\.\w+|norm_in|norm_out|embed)\.?(bias|weight)?$/, [256]],
    [/head\.blocks\.\d+\.gamma$/, [256]],
    [/head\.out\.weight$/, [256, 903]],
    [/head\.out\.bias$/, [903]],
    [/head\.source_in\.weight$/, [903, 256]],
    [/head\.source_in\.bias$/, [256]],
    [/depthwise\.weight$/, [7, C]],
    [/expand\.weight$/, [C, 640]],
    [/expand\.bias$/, [640]],
    [/project\.weight$/, [640, C]],
    [/frame_position\.weight$/, [3, C]],
    [/prosody_projection\.weight$/, [3, C]],
    [/_tokens$/, [vocab]],
    [/./, [C]],
  ];
  if (name === "model.head.embed.weight") return [7, C + 3, 256];
  return rules.find(([pattern]) => pattern.test(name))![1];
}

interface WeightOptions {
  seed?: number | null | undefined;
  vocab?: number | null | undefined;
  voices?: number | null | undefined;
  /** The `student_config` of the header (config.json's), if it must differ from `STUDENT_CONFIG`. */
  studentConfig?: Record<string, unknown> | null | undefined;
  /** The mean of the duration output: sets the size of the predicted durations. */
  durationBias?: number | null | undefined;
}

/** The `student_config` of a model that fits the engine: `STUDENT_CONFIG` of
 * crates/aula-voice-tts/src/weights.rs. */
const STUDENT_CONFIG: Readonly<Record<string, unknown>> = {
  acoustic_layers: 5,
  aperiodic_bias: -3.0,
  breath_noise: true,
  channels: 192,
  context: false,
  dropout: 0.1,
  duration_labels: "own-sound",
  durations: "flow",
  encoder_layers: 4,
  energy_mean: -4.0,
  energy_scale: 2.0,
  f0_max: 600.0,
  f0_min: 50.0,
  feedforward: 640,
  g2p: "aula-en",
  harmonic_limit: 0.1042,
  head: "convnext-src",
  head_blocks: 8,
  head_channels: 256,
  head_fft: 600,
  head_inner: 768,
  head_kernel: 7,
  heads: 4,
  hop: 300,
  kernel: 7,
  max_frames: 6000,
  max_tokens: 512,
  n_fft: 1200,
  n_mels: 80,
  pitch_reference_hz: 200.0,
  predictor_channels: 128,
  prosody: "flow",
  prosody_layers: 2,
  sample_rate: 24000,
  source_aperiodic: true,
  source_fade: 1.0,
  source_phase: "seeded",
  speakers: ["UK_George"],
  unvoiced_noise: 4000.0,
  vocab_size: 178,
  voiced_vowels: false,
};

/** A weight file with random weights (fp32), in the format of `weight_file` (crates/aula-voice-tts). */
export function randomWeights(options: WeightOptions): ArrayBuffer {
  const vocab = options.vocab ?? 178;
  const voices = options.voices ?? 2;
  const next = random(options.seed ?? 2);
  const student_config = options.studentConfig ?? STUDENT_CONFIG;
  const tensors = tensorNames(8).map((name) => [name, shapeOf(name, vocab, voices)] as [string, number[]]);
  const config = { vocab, voices, channels: 192, head_blocks: 8 };
  const declared = tensors.map(([name, shape]): [string, number[], "f32"] => [name, shape, "f32"]);
  const header = new TextEncoder().encode(
    JSON.stringify({ kind: "student", config, student_config, tensors: declared }),
  );
  const start = Math.ceil((8 + header.length) / 16) * 16;
  const sizes = declared.map(([, s]) => s.reduce((a, b) => a * b, 1));
  const total = start + sizes.reduce((a, n) => a + Math.ceil(n / 4) * 16, 0);
  const file = new ArrayBuffer(total);
  new Uint8Array(file).set(new TextEncoder().encode("AVW2"));
  new DataView(file).setUint32(4, header.length, true);
  new Uint8Array(file).set(header, 8);
  let at = start;
  tensors.forEach(([name], i) => {
    const data = new Float32Array(file, at, sizes[i]);
    const isNorm = /norm[12]?\.weight$|norm(_in|_out)\.weight$/.test(name);
    for (let j = 0; j < sizes[i]; j++) data[j] = name.endsWith("_tokens") ? j % 2 : isNorm ? 1 : 0.2 * next();
    if (name === "model.duration_flow.mean" && options.durationBias != null) data.fill(options.durationBias);
    if (name === "model.duration_flow.scale") data.fill(8);
    at += Math.ceil(sizes[i] / 4) * 16;
  });
  return file;
}

/** SHA-256 of the bytes of a typed array. */
export function sha256(a: ArrayBufferView): string {
  return createHash("sha256")
    .update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
    .digest("hex");
}

/** The float32 bits as an integer line on which neighbours differ by 1 (for ULP distances). */
function ordered(bits: number): number {
  return bits < 0 ? -2147483648 - bits : bits;
}

export interface Difference {
  samples: number;
  identical: number;
  maxAbs: number;
  maxUlp: number;
  /** The ULP distance at the 99th percentile. */
  p99Ulp: number;
  snr: number;
  nonFinite: number;
}

/** How close `ours` is to `reference`: the share of bit-identical values, the largest error, the
 * largest ULP distance and the SNR in dB. */
export function difference(ours: ArrayLike<number>, reference: ArrayLike<number>): Difference {
  const a = Float32Array.from(ours);
  const b = Float32Array.from(reference);
  const ai = new Int32Array(a.buffer),
    bi = new Int32Array(b.buffer);
  const n = Math.min(a.length, b.length);
  const ulps = new Float64Array(n);
  let identical = 0,
    maxAbs = 0,
    signal = 0,
    error = 0,
    nonFinite = 0;
  for (let i = 0; i < n; i++) {
    if (ai[i] === bi[i]) identical++;
    if (!Number.isFinite(a[i])) nonFinite++;
    const e = a[i] - b[i];
    maxAbs = Math.max(maxAbs, Math.abs(e));
    ulps[i] = Math.abs(ordered(ai[i]) - ordered(bi[i]));
    signal += b[i] * b[i];
    error += e * e;
  }
  ulps.sort();
  if (a.length !== b.length) maxAbs = Infinity;
  const snr = error === 0 ? Infinity : 10 * Math.log10(signal / error);
  return {
    samples: n,
    identical,
    maxAbs,
    maxUlp: n ? ulps[n - 1] : 0,
    p99Ulp: n ? ulps[Math.floor(0.99 * (n - 1))] : 0,
    snr,
    nonFinite,
  };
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

/** The quality gates of the hosted (quantized) file against the float32 file of the same release, and of the native code
 * against the WebAssembly. */
export const GATES = { medianFrameSnr: 30, wholeSnr: 25, logMelMean: LOG_MEL_GATES.mean, logMelP99: LOG_MEL_GATES.p99 };
