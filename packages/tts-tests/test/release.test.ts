// The narrator's weight files of the pinned releases of aula-voice. aula makes a float32 weight
// file from the raw model of a release (`model.safetensors` and `config.json`: `weightFile` of
// the engine's `tts`). aula-voice's `aula_voice.avw2` makes the hosted file from it: int8 for the
// acoustic stack and the head blocks, f16 for three head tensors, the rest float32. This test
// checks that:
// - the conversion gives the same bytes two times, and the pinned SHA-256 of both files;
// - with the float32 file, both builds give the durations of ONNX Runtime Web on the release's ONNX
//   export (`model.onnx`), and audio within the SNR limits below;
// - the hosted file gives the durations and the word times of the float32 file, and audio within
//   the quality gates below (`GATES`).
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
  speakCue,
} from "aula-voice";
import { hostedBytes, hostedFiles } from "aula-voice/node";
import * as ort from "onnxruntime-web";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { difference, sha256 } from "../src/fixtures.ts";
import { fft } from "../src/residual.ts";
import { ASSETS, sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { AULA_VOICE_ONNX, AULA_VOICE_ONNX_ES, AULA_VOICE_ONNX_PT, releaseFile } from "../src/release-files.ts";
import { load, options } from "../src/narrator.ts";
import { nodeEngine } from "@beff/aula/node";
import { catalogLanguage, catalogVoice, getEngine, getCatalogMemoized } from "aula-engine";

/** The root bag of the tests. */
const tested = await nodeEngine();

/** Real cues: a heading, and paragraphs with numbers and a question; the last one is
 * longer than one model call. */
const CUES: string[] = [
  "One request, three layers.",
  "In 2023, it covered $250,000 per depositor!",
  "Why does the move wait? It starts on the first word of its say, and not before.",
  "A move gets the frames of its share of the say, from the first word of the say. Each play in it gets an equal part, in whole frames. In a play, the longest animation fills the part. A shorter one keeps its length in proportion and holds its end state, and finish runs for all of them on the last frame.",
];

/** One cue in Brazilian Portuguese (#1429): the full pass of cues, the long cue over one model
 * call and the cold-cache race is English below. What differs in pt-BR is the model and its ONNX
 * export, and one cue in each build (parity and optimized) proves those; the forms of its rules
 * (numbers, amounts, file names) are pinned as tokens in `portuguese.test.ts` of aula-voice,
 * with no model run. */
const CUES_PT: string[] = ["Um pedido, três camadas."];

/** One cue in Spanish (#1418, with `¿` and `¡`), for the same reason as the
 * pt-BR cue above; the forms of its rules are pinned as tokens in `spanish.test.ts` of
 * aula-voice, with no model run. */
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
function logMelDifference(ours: ArrayLike<number>, reference: ArrayLike<number>): { mean: number; p99: number } {
  const [a, b] = [logMel(ours), logMel(reference)];
  const frames = a.map((frame, f) => frame.reduce((sum, v, i) => sum + Math.abs(v - (b[f]?.[i] ?? 0)), 0) / MEL_BANDS);
  const sorted = frames.toSorted((x, y) => x - y);
  return {
    mean: frames.reduce((sum, v) => sum + v, 0) / Math.max(frames.length, 1),
    p99: sorted[Math.min(sorted.length - 1, Math.floor(0.99 * sorted.length))] ?? 0,
  };
}

/** The quality gates of the hosted (quantized) file against the float32 file of the same release. */
const GATES = { medianFrameSnr: 30, wholeSnr: 25, logMelMean: 0.1, logMelP99: 0.25 };

/** The first word of each sentence of the words of `text`. */
function sentenceStarts(words: readonly string[]): number[] {
  return words.flatMap((_, i) => (i === 0 || /[.?!]$/.test(words[i - 1] ?? "") ? [i] : []));
}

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
    await using _run = await videoRun(await nodeEngine());
    const cases = [
      {
        name: "en",
        files: AULA_VOICE_FILES,
        f32: "3fb9624486fb11a2d82b89f322bece3c34ec4a396f8e3301921a5e8f88652332",
        language: "en" as const,
        cues: CUES,
        onnxFile: AULA_VOICE_ONNX,
        release: AULA_VOICE_RELEASE,
        full: true,
      },
      {
        name: "pt-BR",
        files: AULA_VOICE_FILES_PT,
        f32: "a44219224b64a994b82d50a2a52fc164b0177648866bca0abc0518f11f172903",
        language: "pt-br" as const,
        cues: CUES_PT,
        onnxFile: AULA_VOICE_ONNX_PT,
        release: AULA_VOICE_RELEASE_PT,
        full: false,
      },
      {
        name: "es",
        files: AULA_VOICE_FILES_ES,
        f32: "d784fbcb9692087bf0520c19f40791dcb1e3a6e30ef498e7140c99717d38f5a2",
        language: "es" as const,
        cues: CUES_ES,
        onnxFile: AULA_VOICE_ONNX_ES,
        release: AULA_VOICE_RELEASE_ES,
        full: false,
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

      ort.env.wasm.numThreads = 1;
      const model = load(tested, f32);
      const reference = await releaseBytes(kase.onnxFile, kase.release);
      const results = [];
      /** The optimized build's output of each call, reused in the hosted comparison below. */
      const optimized: ReturnType<typeof model.speak>[] = [];
      for (const parity of [true, false]) {
        model.setParity(parity);
        const session = await ort.InferenceSession.create(reference, {
          executionProviders: ["wasm"],
          graphOptimizationLevel: parity ? "disabled" : "all",
        });
        for (const [index, ids] of calls.entries()) {
          const ours = model.speak(Uint32Array.from(ids), options({}));
          if (!parity) optimized[index] = ours;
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
            `${kase.name} ${parity ? "parity" : "optimized"}, ${String(ids.length)} tokens: median frame SNR ${frameSnr.toFixed(1)} dB, whole SNR ${snr.toFixed(1)} dB` +
              (equal && sha256(ours.audio) === sha256(audio) ? ", same bytes" : ""),
          );
        }
        await session.release();
      }

      // The hosted file against the float32 file: the same durations and word times, and audio
      // within `GATES`.
      model.setParity(false);
      const hosted = load(tested, avw);
      hosted.setParity(false);
      for (const [index, ids] of calls.entries()) {
        const exact = optimized[index];
        if (exact == null) throw new Error(`no optimized speech for call ${String(index)}`);
        const small = hosted.speak(Uint32Array.from(ids), options({}));
        const equal = Array.from(small.durations).join() === Array.from(exact.durations).join();
        const frameSnr = medianFrameSnr(Float32Array.from(small.audio), Float32Array.from(exact.audio));
        const wholeSnr = difference(small.audio, exact.audio).snr;
        const mel = logMelDifference(small.audio, exact.audio);
        console.log(
          `${kase.name} hosted against float32, ${String(ids.length)} tokens: median frame SNR ${frameSnr.toFixed(1)} dB, whole SNR ${wholeSnr.toFixed(1)} dB, log-mel ${mel.mean.toFixed(3)} / p99 ${mel.p99.toFixed(3)} dB`,
        );
        expect({
          equalDurations: equal,
          medianFrameSnr: frameSnr >= GATES.medianFrameSnr,
          wholeSnr: wholeSnr >= GATES.wholeSnr,
          logMelMean: mel.mean <= GATES.logMelMean,
          logMelP99: mel.p99 <= GATES.logMelP99,
        }).toEqual({ equalDurations: true, medianFrameSnr: true, wholeSnr: true, logMelMean: true, logMelP99: true });
      }
      for (const text of kase.cues) {
        const words = text.split(" ");
        const pace = { sentences: sentenceStarts(words), sentencePause: 0.4 };
        // The word times and the sounds of the sentences. The length of the speech may differ
        // by one 10 ms frame: its last sound ends at a level threshold (`sound_span` of
        // aula-script), and the quiet decay of the last sound can cross it.
        const clock = (m: typeof model) => {
          const spoken = speakCue(m, RATE, kase.language, words, pace);
          if (spoken._tag === "Left") throw new Error(`no speech for "${text}": ${spoken.left}`);
          const { words: times, sentences, sounds } = spoken.right;
          return { words: times, sentences, sounds };
        };
        expect(clock(hosted)).toEqual(clock(model));
      }
      for (const result of results) {
        expect(result).toEqual({
          ...result,
          equalDurations: true,
          snrAtLeast40: true,
          ...(result.build === "parity" ? { medianFrameSnrAtLeast100: true } : { medianFrameSnrAtLeast50: true }),
        });
      }
    }
  },
);
