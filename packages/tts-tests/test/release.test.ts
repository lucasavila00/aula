// The narrator's weight files of the pinned releases of aula-voice. aula makes a float32 weight
// file from the raw model of a release (`model.safetensors` and `config.json`: `weightFile` of
// the engine's `tts`). aula-voice's `aula_voice.avw2` makes the hosted file from it: int8 for the
// acoustic stack and the head blocks, f16 for three head tensors, the rest float32. This test
// checks that:
// - the conversion gives the same bytes two times, and the pinned SHA-256 of both files;
// - with the float32 file, the engine gives the durations of ONNX Runtime Web on the release's ONNX
//   export (`model.onnx`, with no graph optimizations), and audio within the limits below. The engine
//   has no code for one language, so only Spanish runs this: its cue has the strictest limits. The
//   parity build is in parity.test.ts;
// - for each language, the hosted file gives the durations of the float32 file, and audio within
//   the quality gates below (`GATES`). The word times come from the durations.
//
// Why this test does not require byte identity with ONNX Runtime:
// The head is `convnext-src` (aula-voice ADR-001 / arm 23). The trunk matches bit-
// for-bit across runtimes, but the head builds a seeded harmonic source at F0, takes its forward
// STFT as an input, and sets output phase = source phase + a learned correction. The running
// phase of that source is float64 work (aula-voice `export.SourceGraph`); a ULP of error there
// rotates every later harmonic. So:
// - even PyTorch CPU against the same weights on CUDA is only about 54–76 dB on this head
//   (aula-voice#99);
// - aula-voice's own export rule against PyTorch is therefore 50 dB, not bit-exact;
// - the Rust engine against ONNX Runtime Web lands around 122 dB here (not the same
//   float64 ops, so SHA-256 of the PCM differs).
// Requiring `sameBytes` would force the engine to clone ORT's float64 path for no audible gain.
// But a 50 dB floor against ORT would be too loose: that number already budgets for the
// CPU-vs-CUDA gap. The floors are therefore equal durations, a median frame SNR and a
// whole-call SNR (`FLOORS`), and the levels below.
// An engine bug makes many frames bad, and the median finds it; the whole-call floor finds a very
// large error in a few frames.
//
// In a few frames of the English weights, the phase that the head gives is very sensitive: one
// rounding step in the source turns it by a large angle. PyTorch then differs from itself by up to
// 0.9 dB (log-mel 99th percentile of the audio), and the levels that the model asks for stay
// almost the same. The phase of these frames has no right value, so a distance of the audio there
// does not find a fault of the engine. Thus the worst frames of the float32 file have the distance
// of the levels (`levelDifference`: the power of each bin that the head gives, before the phase).
// The phase has the median frame SNR: a fault in it is in many frames.
//
// Each voice samples its pitch. The network of the pitch runs 8 times, one after the other, and each run adds its
// float32 rounding to the pitch: about 1e-7 of log F0. The phase is the sum of the pitch, so each frame has a small drift
// (50 to 80 dB), and it moves the levels by up to 0.07 dB in the longest call. The hosted file adds the rounding of int8.
// A few frames then turn, and the limit of the whole call allows them. The gates of a voice (`gates` of its case) are for
// its cues: the short cues of Portuguese and Spanish have stricter ones.
//
// The reference is ONNX Runtime's plain graph. Its optimized graph drifts from its
// own plain graph, so a comparison with it measures ONNX Runtime and not the engine.
//
// The inputs are the token batches of real cues (the engine's `tokenBatches`: the G2P of the
// language and Kokoro's token table).
// It gets the release files (about 70 MB) with the product's download (`hostedFiles`): from the
// asset cache, downloaded there on first use (#1530).

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_RELEASE_ES,
  AULA_VOICE_RELEASE_PT,
  AULA_VOICE_RELEASE,
  type ModelFile,
} from "aula-voice";
import { hostedBytes, hostedFiles } from "aula-voice/program";
import * as ort from "onnxruntime-web";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { difference } from "../src/fixtures.ts";
import { LOG_MEL_GATES, levelDifference, logMelDifference } from "../src/mel.ts";
import { ASSETS, sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { AULA_VOICE_ONNX_ES, ONNX_SPECTRUM, releaseFile, withSpectrum } from "../src/release-files.ts";
import { load, options } from "../src/narrator.ts";
import { pageEngine } from "aula-engine/test";
import { catalogLanguage, catalogVoice, getEngine, getCatalogMemoized } from "aula-engine";

/** The root bag of the tests. */
const tested = await pageEngine();

/** Real cues: a heading, and paragraphs with numbers and a question. */
const CUES: string[] = [
  "One request, three layers.",
  "In 2023, it covered $250,000 per depositor!",
  "Why does the move wait? It starts on the first word of its say, and not before.",
];

/** One cue in Brazilian Portuguese (#1429). The forms of its rules (numbers, amounts, file names) are
 * pinned as tokens in `portuguese.test.ts` of aula-voice, with no model run. */
const CUES_PT: string[] = ["Um pedido, três camadas."];

/** One cue in Spanish (#1418, with `¿` and `¡`). The forms of its rules are pinned as tokens in
 * `spanish.test.ts` of aula-voice, with no model run. */
const CUES_ES: string[] = ["¿Por qué espera la jugada? ¡Empieza en la primera palabra de su frase, y no antes!"];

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
/** The quality gates of the hosted (quantized) file against the float32 file of the same release. */
const GATES = { medianFrameSnr: 30, wholeSnr: 25, logMelMean: LOG_MEL_GATES.mean, logMelP99: LOG_MEL_GATES.p99 };

/** The limits of the float32 file against ONNX Runtime, for the Spanish cue. */
const FLOORS = { medianFrameSnr: 70, wholeSnr: 60, levelP99: 0.03 };

/** The bag of the tests: the hosted files in the asset cache, as the CLI gets them. The values
 * of the run live as long as the test file. */
const capabilities = voiceBag(sharedStorage);

const hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** `file` of the release `release`, from the asset cache (`hostedFiles`: downloaded on first
 * use and checked by its SHA-256). */
async function releaseBytes(file: ModelFile, release: string): Promise<Uint8Array> {
  const [bytes] = await hostedFiles(capabilities, ASSETS, [releaseFile(tested, file, release)]);
  if (!bytes) throw new Error(`no bytes for ${file.name} of ${release}`);
  return bytes;
}

test(
  "the weight files are the releases' models: the float32 file gives ONNX Runtime's output, the hosted file passes the gates",
  { timeout: 900_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    const cases = [
      {
        name: "en",
        files: AULA_VOICE_FILES,
        f32: "f81272e43d66df5093219c428ba81a4981306dbf4762df33164b3de3a2e04e59",
        language: "en" as const,
        cues: CUES,
        onnxFile: null,
        release: AULA_VOICE_RELEASE,
        full: true,
        gates: { ...GATES, wholeSnr: 20 },
      },
      {
        name: "pt-BR",
        files: AULA_VOICE_FILES_PT,
        f32: "7f42c47c23aeb57275d03cb218ac222458e5eaa26f7e63cdce203c77ab541866",
        language: "pt-BR" as const,
        cues: CUES_PT,
        onnxFile: null,
        release: AULA_VOICE_RELEASE_PT,
        full: false,
        gates: GATES,
      },
      {
        name: "es",
        files: AULA_VOICE_FILES_ES,
        f32: "fb3a8c92d16dac1d4fb34b03a816f57a6bb340b7398c98901b35d2b041a63ff1",
        language: "es" as const,
        cues: CUES_ES,
        onnxFile: AULA_VOICE_ONNX_ES,
        release: AULA_VOICE_RELEASE_ES,
        full: false,
        gates: GATES,
      },
    ];
    const catalog = await getCatalogMemoized(tested);
    for (const kase of cases) {
      const weights = catalogVoice(catalog, catalogLanguage(catalog, kase.language).defaultVoice).files[0];
      if (weights == null) throw new Error(`the ${kase.name} aula voice has no weight file`);
      const downloaded = await capabilities.assets.hosted(weights);
      if (downloaded._tag === "Left") throw new Error(downloaded.left);
      const avw = downloaded.right;
      expect(hex(avw)).toBe(weights.sha256);
      // The conversion is deterministic: the raw files of the release give the float32 file's bytes.
      const rawModel = await releaseBytes(kase.files.model, kase.release);
      const rawConfig = await releaseBytes(kase.files.config, kase.release);
      const f32 = getEngine(tested).tts.weightFile(rawModel, rawConfig);
      expect(hex(getEngine(tested).tts.weightFile(rawModel, rawConfig))).toBe(hex(f32));
      expect(hex(f32)).toBe(kase.f32);

      // Concurrent calls on a cold cache folder never race on temporary `.part` files. The cold
      // cache is generic machinery: the full case (English) runs it, the other languages do not
      // repeat it.
      const concurrent: Uint8Array[] = [];
      if (kase.full) {
        await using coldFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-cold-"));
        const cold = coldFolder.path;
        const localFetch = (): Promise<Response> =>
          Promise.resolve(
            new Response(new Uint8Array(avw), { status: 200, headers: { "Content-Length": String(avw.byteLength) } }),
          );
        for (const got of await Promise.all(
          Array.from({ length: 6 }, () => hostedBytes({ ...capabilities, http: localFetch }, cold, null, weights)),
        )) {
          if (got._tag === "Left") throw new Error(got.left);
          concurrent.push(got.right);
        }
      }
      for (const built of concurrent) expect(hex(built)).toBe(weights.sha256);

      const calls = kase.cues.flatMap((text) =>
        getEngine(tested)
          .tts.tokenBatches(text, kase.language, [])
          .map(({ ids }) => [0, ...ids, 0]),
      );

      const model = load(tested, f32);
      const exact = calls.map((ids) => model.speak(Uint32Array.from(ids), options({})));
      /** What of the float32 file is not as ONNX Runtime gives it. */
      const faults: string[] = [];
      if (kase.onnxFile != null) {
        ort.env.wasm.numThreads = 1;
        const session = await ort.InferenceSession.create(
          withSpectrum(await releaseBytes(kase.onnxFile, kase.release)),
          { executionProviders: ["wasm"], graphOptimizationLevel: "disabled" },
        );
        for (const [index, ids] of calls.entries()) {
          const ours = exact[index];
          const out = await session.run({
            input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
            voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
            // The engine always speaks at speed 1 (issue #527).
            speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
          });
          const audio = out["audio"]?.data;
          const durations = out["durations"]?.data;
          const spectrum = out[ONNX_SPECTRUM]?.data;
          if (
            ours == null ||
            !(audio instanceof Float32Array) ||
            !(durations instanceof BigInt64Array) ||
            !(spectrum instanceof Float32Array)
          ) {
            throw new Error("the graph has no audio, durations or spectrum");
          }
          const frameSnr = medianFrameSnr(Float32Array.from(ours.audio), audio);
          const wholeSnr = difference(ours.audio, audio).snr;
          const level = levelDifference(ours.spectrum, spectrum);
          console.log(
            `${kase.name} against ONNX Runtime, ${String(ids.length)} tokens: median frame SNR ${frameSnr.toFixed(1)} dB, whole SNR ${wholeSnr.toFixed(1)} dB, levels p99 ${level.p99.toFixed(4)} dB`,
          );
          if (Array.from(ours.durations).join() !== Array.from(durations, Number).join()) faults.push("durations");
          if (!(frameSnr >= FLOORS.medianFrameSnr)) faults.push("median frame SNR");
          if (!(wholeSnr >= FLOORS.wholeSnr)) faults.push("whole SNR");
          if (!(level.p99 <= FLOORS.levelP99)) faults.push("levels");
        }
        await session.release();
      }
      expect(faults).toEqual([]);

      // The hosted file against the float32 file: the same durations, and audio within the gates.
      const hosted = load(tested, avw);
      for (const [index, ids] of calls.entries()) {
        const full = exact[index];
        if (full == null) throw new Error(`no speech of the float32 file for call ${String(index)}`);
        const small = hosted.speak(Uint32Array.from(ids), options({}));
        const equal = Array.from(small.durations).join() === Array.from(full.durations).join();
        const frameSnr = medianFrameSnr(Float32Array.from(small.audio), Float32Array.from(full.audio));
        const wholeSnr = difference(small.audio, full.audio).snr;
        const mel = logMelDifference(small.audio, full.audio);
        console.log(
          `${kase.name} hosted against float32, ${String(ids.length)} tokens: median frame SNR ${frameSnr.toFixed(1)} dB, whole SNR ${wholeSnr.toFixed(1)} dB, log-mel ${mel.mean.toFixed(3)} / p99 ${mel.p99.toFixed(3)} dB`,
        );
        expect({
          equalDurations: equal,
          medianFrameSnr: frameSnr >= kase.gates.medianFrameSnr,
          wholeSnr: wholeSnr >= kase.gates.wholeSnr,
          logMelMean: mel.mean <= kase.gates.logMelMean,
          logMelP99: mel.p99 <= kase.gates.logMelP99,
        }).toEqual({ equalDurations: true, medianFrameSnr: true, wholeSnr: true, logMelMean: true, logMelP99: true });
      }
    }
  },
);
