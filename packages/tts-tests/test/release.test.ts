// The narrator's weight file from the pinned release of aula-voice, against ONNX Runtime Web on the
// release's dequantized ONNX for the same weights (`model.f16-text-fp32-dequantized.onnx`). aula
// makes the weight file from the raw model of the release (`model.f16-text-fp32.safetensors` and
// `config.json`: `studentWeightFile` of @beff/aula-narration's avw.ts). This test checks that:
// - the conversion gives the same bytes two times, and the pinned SHA-256;
// - both builds give the durations of ONNX Runtime Web, and audio within the SNR limits below.
//
// Why this test no longer requires byte identity (v0.1.x did; v0.2.0 cannot):
// v0.2.0's head is `convnext-src` (aula-voice ADR-001 / arm 23). The trunk still matches bit-
// for-bit across runtimes, but the head builds a seeded harmonic source at F0, takes its forward
// STFT as an input, and sets output phase = source phase + a learned correction. The running
// phase of that source is float64 work (aula-voice `export.SourceGraph`); a ULP of error there
// rotates every later harmonic. So:
// - even PyTorch CPU against the same weights on CUDA is only about 54–76 dB on this head
//   (aula-voice#99; the old ConvNeXt head was about 110 dB);
// - aula-voice's own export rule against PyTorch is therefore 50 dB, not bit-exact;
// - the Rust engine against ONNX Runtime Web lands around 122 dB here (still not the same
//   float64 ops, so SHA-256 of the PCM differs).
// Requiring `sameBytes` would force the engine to clone ORT's float64 path for no audible gain.
// But a 50 dB floor against ORT would be too loose: that number already budgets for the
// CPU-vs-CUDA gap, and the parity build is ~70 dB above it, so a real engine bug could still
// clear 50 dB. The floors are therefore:
// - parity build: equal durations, median frame SNR ≥ 100 dB (catches engine bugs the way
//   `sameBytes` did), whole-call SNR ≥ 40 dB;
// - optimized build: equal durations, median frame SNR ≥ 50 dB, whole-call SNR ≥ 40 dB.
// An engine bug makes many frames bad, and the median finds it; the 40 dB floor finds a very
// large error in a few frames.
//
// The inputs are the token batches of real cues (misaki and Kokoro's token table, at most 250
// tokens a call, as the narrator calls the model).
// It downloads about 100 MB on first use (the workflow caches them), so it runs in CI; outside CI it
// skips when the files are missing.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import {
  AULA_VOICE_FILES,
  AULA_VOICE_WEIGHTS,
  batchesOf,
  britishPhonemizer,
  KOKORO_VOCAB,
  MAX_TOKENS,
  studentWeightFile,
  tokenize,
} from "@beff/aula-narration";
import { aulaVoiceFolder, aulaVoiceWeightFile, type FsCapability } from "@beff/aula-narration/node";
import * as ort from "onnxruntime-web";
import { expect, test } from "vitest";

import { difference, sha256 } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";

/** The release's dequantized ONNX for the f16-text-fp32 weights: the reference of the engine. */
const ONNX = {
  url: "https://github.com/lucasavila00/aula-voice/releases/download/v0.2.10/model.f16-text-fp32-dequantized.onnx",
  path: "model.f16-text-fp32-dequantized.onnx",
  bytes: 35_158_771,
  sha256: "88ad596191e009ec1d9e7a6e8b06e4abeabc799cf6afb078997ec958abe83ab3",
};

/** Real cues: a heading, and paragraphs with numbers and a question; the last one is
 * longer than one model call. */
const CUES: string[] = [
  "One request, three layers.",
  "In 2023, it covered $250,000 per depositor!",
  "Why does the move wait? It starts on the first word of its say, and not before.",
  "A move gets the frames of its share of the say, from the first word of the say. Each play in it gets an equal part, in whole frames. In a play, the longest animation fills the part. A shorter one keeps its length in proportion and holds its end state, and finish runs for all of them on the last frame.",
];

const MODELS = path.join(os.homedir(), ".cache/aula/models");

/** The samples of one frame of the model (its hop). */
const HOP = 300;
/** A frame is silent when its reference energy is less than this part of the mean frame energy of
 * the call (-60 dB). The SNR of a silent frame is noise, so the median does not use it. */
const SILENT = 1e-6;

/** The median SNR (dB) of the frames of `ours` against `reference`, without the silent frames. */
function medianFrameSnr(ours: Float32Array, reference: Float32Array): number {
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
const folder = aulaVoiceFolder(MODELS);
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const present = existsSync(path.join(folder, AULA_VOICE_WEIGHTS.path)) && existsSync(path.join(folder, ONNX.path));

const hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** A raw file of the release, as the narrator kept it. */
const raw = async (file: { path: string }): Promise<Uint8Array> =>
  new Uint8Array(await fs.readFile(path.join(folder, file.path)));

/** The release's ONNX export, kept in the models folder. */
async function onnx(): Promise<Uint8Array> {
  const file = path.join(folder, ONNX.path);
  if (existsSync(file)) {
    const kept = new Uint8Array(await fs.readFile(file));
    if (hex(kept) === ONNX.sha256) return kept;
  }
  const response = await fetch(ONNX.url);
  expect(response.ok).toBe(true);
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect({ bytes: bytes.length, sha256: hex(bytes) }).toEqual({ bytes: ONNX.bytes, sha256: ONNX.sha256 });
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(file, bytes);
  return bytes;
}

test.skipIf(!present && process.env["CI"] === undefined)(
  "the weight file from the release gives ONNX Runtime's output",
  { timeout: 900_000 },
  async () => {
    const avw = await aulaVoiceWeightFile(capabilities, { fetch, models: MODELS, downloading: () => undefined });
    // The conversion is deterministic: the same bytes again, from the kept raw files.
    const rawModel = await raw(AULA_VOICE_FILES.model);
    const rawConfig = await raw(AULA_VOICE_FILES.config);
    const again = studentWeightFile(rawModel, rawConfig);
    expect(hex(again)).toBe(AULA_VOICE_WEIGHTS.sha256);
    expect(hex(avw)).toBe(AULA_VOICE_WEIGHTS.sha256);

    // Concurrent calls on a cold cache folder never race on temporary `.part` files.
    const cold = await fs.mkdtemp(path.join(os.tmpdir(), "aula-voice-cold-"));
    try {
      const localFetch = (url: string): Promise<Response> => {
        const body = url.endsWith(AULA_VOICE_FILES.model.path) ? rawModel : rawConfig;
        return Promise.resolve(
          new Response(new Uint8Array(body), {
            status: 200,
            headers: { "Content-Length": String(body.byteLength) },
          }),
        );
      };
      const concurrent = await Promise.all(
        Array.from({ length: 6 }, () =>
          aulaVoiceWeightFile(capabilities, { fetch: localFetch, models: cold, downloading: () => undefined }),
        ),
      );
      for (const built of concurrent) expect(hex(built)).toBe(AULA_VOICE_WEIGHTS.sha256);
    } finally {
      await fs.rm(cold, { recursive: true, force: true });
    }

    const phonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));
    const calls: number[][] = [];
    for (const text of CUES) {
      for (const batch of await batchesOf(phonemize, text, MAX_TOKENS)) {
        calls.push([0, ...tokenize(KOKORO_VOCAB, batch).ids, 0]);
      }
    }
    expect(calls.length).toBeGreaterThan(CUES.length);

    ort.env.wasm.numThreads = 1;
    const model = load(avw);
    const reference = await onnx();
    const results = [];
    for (const parity of [true, false]) {
      model.setParity(parity);
      const session = await ort.InferenceSession.create(reference, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: parity ? "disabled" : "all",
      });
      for (const ids of calls) {
        const ours = model.speak(Uint32Array.from(ids), options());
        const out = await session.run({
          input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
          voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
          // The engine always speaks at speed 1 (issue #527).
          speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
        });
        const audio = out["audio"]?.data;
        const durations = out["durations"]?.data;
        if (!(audio instanceof Float32Array) || !(durations instanceof BigInt64Array)) {
          throw new Error("the graph has no audio or durations");
        }
        const equal = Array.from(ours.durations).join() === Array.from(durations, Number).join();
        const snr = equal ? difference(ours.audio, audio).snr : 0;
        const frameSnr = equal ? medianFrameSnr(Float32Array.from(ours.audio), audio) : 0;
        results.push({
          build: parity ? "parity" : "optimized",
          tokens: ids.length,
          equalDurations: equal,
          ...(parity ? { medianFrameSnrAtLeast100: frameSnr >= 100 } : { medianFrameSnrAtLeast50: frameSnr >= 50 }),
          snrAtLeast40: snr >= 40,
        });
        console.log(
          `${parity ? "parity" : "optimized"}, ${String(ids.length)} tokens: median frame SNR ${frameSnr.toFixed(1)} dB, whole SNR ${snr.toFixed(1)} dB` +
            (equal && sha256(ours.audio) === sha256(audio) ? ", same bytes" : ""),
        );
      }
      await session.release();
    }
    for (const result of results) {
      expect(result).toEqual({
        ...result,
        equalDurations: true,
        snrAtLeast40: true,
        ...(result.build === "parity" ? { medianFrameSnrAtLeast100: true } : { medianFrameSnrAtLeast50: true }),
      });
    }
  },
);
