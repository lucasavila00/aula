// The narrator's weight files of the pinned releases of aula-voice. aula makes a float32 weight
// file from the raw model of a release (`model.safetensors` and `config.json`: `weightFile` of
// the engine's `tts`). aula-voice's `aula_voice.avw2` makes the hosted file from it: int8 for the
// acoustic stack and the head blocks, f16 for three head tensors, the rest float32. This test
// checks that:
// - the conversion gives the same bytes two times, and the pinned SHA-256 of both files;
// - with the float32 file, both builds give the durations of ONNX Runtime Web on the release's ONNX
//   export (`model.onnx`, with no graph optimizations), and audio within the limits below;
// - the hosted file gives the durations and the word times of the float32 file, and audio within
//   the quality gates below (`GATES`).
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
// CPU-vs-CUDA gap, and the parity build is ~70 dB above it, so a real engine bug could still
// clear 50 dB. The floors of both builds are therefore equal durations, median frame SNR ≥ 100 dB
// (catches engine bugs), whole-call SNR ≥ 40 dB, and the levels below.
// An engine bug makes many frames bad, and the median finds it; the 40 dB floor finds a very
// large error in a few frames.
//
// In a few frames of the English weights, the phase that the head gives is very sensitive: one
// rounding step in the source turns it by a large angle. PyTorch then differs from itself by up to
// 0.9 dB (log-mel 99th percentile of the audio), and the levels that the model asks for stay
// almost the same. The phase of these frames has no right value, so a distance of the audio there
// does not find a fault of the engine. Thus the worst frames of the float32 file have the distance
// of the levels (`levelDifference`: the power of each bin that the head gives, before the phase),
// for each voice. The phase has the median frame SNR: a fault in it is in many frames. It is 100 dB
// or more for a voice with no such frames.
//
// The English voice samples its pitch, so its limits are lower (`floors`, `levelP99` and `gates` of its case). Its
// network runs 8 times, one after the other, and each run adds its float32 rounding to the pitch: about 1e-7 of log F0.
// The phase is the sum of the pitch, so each frame has a small drift (about 50 dB), and it moves the levels by up to
// 0.05 dB. The hosted file adds the rounding of int8. In the short heading, a few frames then turn: the mean of the
// log-mel distance stays under 0.1 dB, and the limits of the whole call and of the worst frames allow those frames.
//
// The reference is ONNX Runtime's plain graph for both builds. Its optimized graph drifts from its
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

import { difference, sha256 } from "../src/fixtures.ts";
import { LOG_MEL_GATES, levelDifference, logMelDifference } from "../src/mel.ts";
import { ASSETS, sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import {
  AULA_VOICE_ONNX,
  AULA_VOICE_ONNX_ES,
  AULA_VOICE_ONNX_PT,
  ONNX_SPECTRUM,
  releaseFile,
  withSpectrum,
} from "../src/release-files.ts";
import { load, options } from "../src/narrator.ts";
import { pageEngine } from "aula-engine/test";
import { catalogLanguage, catalogVoice, getEngine, getCatalogMemoized } from "aula-engine";

/** The root bag of the tests. */
const tested = await pageEngine();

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
/** The quality gates of the hosted (quantized) file against the float32 file of the same release. */
const GATES = { medianFrameSnr: 30, wholeSnr: 25, logMelMean: LOG_MEL_GATES.mean, logMelP99: LOG_MEL_GATES.p99 };

/** The sentences of `text`. */
const sentencesOf = (text: string) => text.split(/(?<=[.?!]) /).map((plain) => ({ words: plain.split(" "), plain }));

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
        f32: "d7a8222e59ca0c0565cf21465da2bfd7c3cf96c7676136c93854ad9d4851bd2a",
        language: "en" as const,
        cues: CUES,
        onnxFile: AULA_VOICE_ONNX,
        release: AULA_VOICE_RELEASE,
        full: true,
        floors: { medianFrameSnr: 45 },
        levelP99: 0.05,
        gates: { ...GATES, wholeSnr: 10, logMelP99: 1.3 },
      },
      {
        name: "pt-BR",
        files: AULA_VOICE_FILES_PT,
        f32: "c44e65cb8def6cfae474a4004919983b1b1aa9e55f78fa639386d8dc7b6365b0",
        language: "pt-br" as const,
        cues: CUES_PT,
        onnxFile: AULA_VOICE_ONNX_PT,
        release: AULA_VOICE_RELEASE_PT,
        full: false,
        floors: { medianFrameSnr: 100, wholeSnr: 40 },
        levelP99: 0.01,
        gates: GATES,
      },
      {
        name: "es",
        files: AULA_VOICE_FILES_ES,
        f32: "cf9df34449a310f20ff28366ff49e85ddbe105aff92ba1a0a639441629af640e",
        language: "es" as const,
        cues: CUES_ES,
        onnxFile: AULA_VOICE_ONNX_ES,
        release: AULA_VOICE_RELEASE_ES,
        full: false,
        floors: { medianFrameSnr: 100, wholeSnr: 40 },
        levelP99: 0.01,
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

      ort.env.wasm.numThreads = 1;
      const model = load(tested, f32);
      const reference = await releaseBytes(kase.onnxFile, kase.release);
      const results = [];
      /** The optimized build's output of each call, reused in the hosted comparison below. */
      const optimized: ReturnType<typeof model.speak>[] = [];
      const session = await ort.InferenceSession.create(withSpectrum(reference), {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "disabled",
      });
      // The output of ONNX Runtime for each call: the reference of both builds.
      const references = [];
      for (const ids of calls) {
        references.push(
          await session.run({
            input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
            voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
            // The engine always speaks at speed 1 (issue #527).
            speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
          }),
        );
      }
      await session.release();
      for (const parity of [true, false]) {
        model.setParity(parity);
        for (const [index, ids] of calls.entries()) {
          const ours = model.speak(Uint32Array.from(ids), options({}));
          if (!parity) optimized[index] = ours;
          const out = references[index] ?? {};
          const audio = out["audio"]?.data;
          const durations = out["durations"]?.data;
          const spectrum = out[ONNX_SPECTRUM]?.data;
          if (
            !(audio instanceof Float32Array) ||
            !(durations instanceof BigInt64Array) ||
            !(spectrum instanceof Float32Array)
          ) {
            throw new Error("the graph has no audio, durations or spectrum");
          }
          const equal = Array.from(ours.durations).join() === Array.from(durations, Number).join();
          const snr = equal ? difference(ours.audio, audio).snr : 0;
          const frameSnr = equal ? medianFrameSnr(Float32Array.from(ours.audio), audio) : 0;
          const mel = logMelDifference(ours.audio, audio);
          const level = levelDifference(ours.spectrum, spectrum);
          const gates = {
            medianFrameSnr: frameSnr >= kase.floors.medianFrameSnr,
            wholeSnr: snr >= (kase.floors.wholeSnr ?? -Infinity),
            levelP99: level.p99 <= kase.levelP99,
          };
          results.push({ build: parity ? "parity" : "optimized", tokens: ids.length, equalDurations: equal, ...gates });
          console.log(
            `${kase.name} ${parity ? "parity" : "optimized"}, ${String(ids.length)} tokens: median frame SNR ${frameSnr.toFixed(1)} dB, whole SNR ${snr.toFixed(1)} dB, log-mel ${mel.mean.toFixed(3)} / p99 ${mel.p99.toFixed(3)} dB, levels p99 ${level.p99.toFixed(4)} dB` +
              (equal && sha256(ours.audio) === sha256(audio) ? ", same bytes" : ""),
          );
        }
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
          medianFrameSnr: frameSnr >= kase.gates.medianFrameSnr,
          wholeSnr: wholeSnr >= kase.gates.wholeSnr,
          logMelMean: mel.mean <= kase.gates.logMelMean,
          logMelP99: mel.p99 <= kase.gates.logMelP99,
        }).toEqual({ equalDurations: true, medianFrameSnr: true, wholeSnr: true, logMelMean: true, logMelP99: true });
      }
      for (const text of kase.cues) {
        // The word times of the sentences. The length of the speech may differ
        // by one 10 ms frame: its last sound ends at a level threshold (`sound_span` of
        // aula-script), and the quiet decay of the last sound can cross it.
        const clock = (m: typeof model) =>
          sentencesOf(text).map((sentence) => {
            const spoken = m.speakSentence(sentence, kase.language);
            if (spoken.tag === "err") throw new Error(`no speech for "${sentence.plain}": ${spoken.val}`);
            return spoken.val.words;
          });
        expect(clock(hosted)).toEqual(clock(model));
      }
      for (const { build, tokens, ...gates } of results) {
        expect({ build, tokens, ...gates }).toEqual({
          build,
          tokens,
          ...Object.fromEntries(Object.keys(gates).map((gate) => [gate, true])),
        });
      }
    }
  },
);
