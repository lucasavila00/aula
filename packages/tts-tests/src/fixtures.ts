// Shared parts of the narrator engine tests: random weight files, seeded random numbers,
// and byte comparisons of float32 arrays.
import { createHash } from "node:crypto";
import { tensorNames, type Kind } from "./format.ts";
import { cosf, sinf } from "./musl.ts";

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

/** The shape of a tensor of a weight file, from its name (as in engine.test.ts). */
function shapeOf(name: string, kind: Kind, vocab: number, voices = 2): number[] {
  const C = 192;
  const rules: [RegExp, number[]][] = [
    [/^model\.tokens\.weight$/, [vocab, C]],
    [/^model\.stress\.weight$/, [3, C]],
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
    [/head\.out\.weight$/, [256, 1202]],
    [/head\.out\.bias$/, [1202]],
    [/depthwise\.weight$/, [7, C]],
    [/expand\.weight$/, [C, 640]],
    [/expand\.bias$/, [640]],
    [/project\.weight$/, [640, C]],
    [/duration\.conv1\.weight$/, [3, C, 128]],
    [/duration\.conv2\.weight$/, [3, 128, 128]],
    [/duration\.(conv\d|norm\d)\.(bias|weight)$/, [128]],
    [/duration\.out\.weight$/, [128, kind === "tiny-voca" ? 2 : 1]],
    [/duration\.out\.bias$/, [kind === "tiny-voca" ? 2 : 1]],
    [/frame_position\.weight$/, [3, C]],
    [/prosody_head\.weight$/, [C, 3]],
    [/prosody_head\.bias$/, [3]],
    [/prosody_projection\.weight$/, [3, C]],
    [/harmonic\.weight$/, [C, 98]],
    [/harmonic\.bias$/, [98]],
    [/vocoder\.noise\.weight$/, [C, 36]],
    [/vocoder\.noise\.bias$/, [36]],
    [/_tokens$/, [vocab]],
    [/^vocoder\.harmonic\.cepstrum/, [96, 257]],
    [/^vocoder\.noise\.cepstrum/, [32, 129]],
    [/^vocoder\.harmonic\.frame/, [257, 512]],
    [/^vocoder\.noise\.frame/, [129, 256]],
    [/./, [C]],
  ];
  if (name === "model.head.embed.weight") return [7, C + 3, 256];
  return rules.find(([pattern]) => pattern.test(name))![1];
}

export interface WeightOptions {
  seed?: number;
  vocab?: number;
  voices?: number;
  /** The `config` of the header, if it must differ from the tensors (a header that lies). */
  config?: Record<string, unknown>;
  /** Changes the shapes of the header (not the data). */
  shapes?: (name: string, shape: number[]) => number[];
  /** Sets one value of a named tensor (for example NaN). */
  poke?: { name: string; index: number; value: number };
  /** The bias of the duration output: sets the size of the predicted durations. */
  durationBias?: number;
}

/**
 * tiny-voca's DFT tables from a formula in float32 (the model's own tables come from its graph).
 * Cepstrum tables [taps, bins]: cos and -sin of the angle of tap position n and bin k (the harmonic
 * filter's last 16 taps are at the end of the frame). Frame tables [bins, size]: the same of bin k
 * and sample n, times the Hann window.
 */
function dftTable(name: string, [rows, cols]: number[]): Float32Array {
  const size = name.includes("harmonic") ? 512 : 256;
  const step = Math.fround((2 * Math.PI) / size);
  const angle = (n: number, k: number) => Math.fround(((n * k) % size) * step);
  const wave = (a: number) => Math.fround(name.endsWith("_real") ? cosf(a) : -sinf(a));
  const out = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (name.includes("cepstrum")) {
        const n = r < 80 || size === 256 ? r : size - 1 - (r - 80);
        out[r * cols + c] = wave(angle(n, c));
      } else {
        const hann = Math.fround(0.5 - Math.fround(0.5 * Math.fround(cosf(Math.fround(c * step)))));
        out[r * cols + c] = Math.fround(wave(angle(c, r)) * hann);
      }
    }
  }
  return out;
}

/** A weight file with random weights (fp32), in the format of aula_voice.engine_weights. */
export function randomWeights(kind: Kind, options: WeightOptions = {}): ArrayBuffer {
  const vocab = options.vocab ?? (kind === "tiny-voca" ? 76 : 178);
  const voices = options.voices ?? 2;
  const next = random(options.seed ?? (kind === "tiny-voca" ? 1 : 2));
  const tensors = tensorNames(kind).map((name) => [name, shapeOf(name, kind, vocab, voices)] as [string, number[]]);
  const config = options.config ?? { vocab, voices, channels: 192, ...(kind === "student" ? { head_blocks: 8 } : {}) };
  const declared = tensors.map(([name, shape]): [string, number[]] => [
    name,
    options.shapes ? options.shapes(name, shape) : shape,
  ]);
  const header = new TextEncoder().encode(JSON.stringify({ kind, dtype: "f32", config, tensors: declared }));
  const start = Math.ceil((8 + header.length) / 16) * 16;
  const sizes = declared.map(([, s]) => s.reduce((a, b) => a * b, 1));
  const total = start + sizes.reduce((a, n) => a + Math.ceil(n / 4) * 16, 0);
  const file = new ArrayBuffer(total);
  new Uint8Array(file).set(new TextEncoder().encode("AVW1"));
  new DataView(file).setUint32(4, header.length, true);
  new Uint8Array(file).set(header, 8);
  let at = start;
  tensors.forEach(([name], i) => {
    const data = new Float32Array(file, at, sizes[i]);
    if (name.startsWith("vocoder.")) {
      data.set(dftTable(name, tensors[i][1]).subarray(0, sizes[i]));
      at += Math.ceil(sizes[i] / 4) * 16;
      return;
    }
    const isNorm = /norm[12]?\.weight$|norm(_in|_out)\.weight$/.test(name);
    for (let j = 0; j < sizes[i]; j++) data[j] = name.endsWith("_tokens") ? j % 2 : isNorm ? 1 : 0.2 * next();
    if (name === "model.duration.out.bias" && options.durationBias !== undefined) data.fill(options.durationBias);
    if (options.poke && name === options.poke.name) data[options.poke.index] = options.poke.value;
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
