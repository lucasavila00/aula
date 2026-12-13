// The narrator's weight file from the pinned release of aula-voice, against ONNX Runtime Web on the
// release's ONNX export of the same float32 weights (`model.onnx`). aula
// makes the weight file from the raw model of the release (`model.safetensors` and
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
// It reads the release files (about 70 MB) from the models folder and never downloads:
// packages/dev-scripts/fetch-assets.ts puts them there, and `pnpm test` runs it first.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_RELEASE_ES,
  AULA_VOICE_RELEASE_PT,
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  AULA_VOICE_RELEASE,
  aulaVoiceUrl,
  batchesOf,
  britishPhonemizer,
  KOKORO_VOCAB,
  MAX_TOKENS,
  type ModelFile,
  portuguesePhonemizer,
  spanishPhonemizer,
  studentWeightFile,
  tokenize,
} from "@beff/aula-narration";
import { aulaVoiceWeightFile, cachedAsset, type FsCapability } from "@beff/aula-narration/node";
import * as ort from "onnxruntime-web";
import { expect, test } from "vitest";

import { difference, sha256 } from "../src/fixtures.ts";
import {
  AULA_VOICE_ONNX,
  AULA_VOICE_ONNX_ES,
  AULA_VOICE_ONNX_PT,
  ASSETS,
  noDownload,
} from "../../dev-scripts/assets.ts";
import { load, options } from "../src/narrator.ts";

/** Real cues: a heading, and paragraphs with numbers and a question; the last one is
 * longer than one model call. */
const CUES: string[] = [
  "One request, three layers.",
  "In 2023, it covered $250,000 per depositor!",
  "Why does the move wait? It starts on the first word of its say, and not before.",
  "A move gets the frames of its share of the say, from the first word of the say. Each play in it gets an equal part, in whole frames. In a play, the longest animation fills the part. A shorter one keeps its length in proportion and holds its end state, and finish runs for all of them on the last frame.",
];

/** The same cues in Brazilian Portuguese (#1429), with numbers an amount in reais and a file
 * name; the last one is longer than one model call. */
const CUES_PT: string[] = [
  "Um pedido, três camadas.",
  "Em 2024, o fundo cobria R$ 250 mil por depositante!",
  "Por que a jogada espera? Ela começa na primeira palavra da sua fala, e não antes.",
  "A narração lê cada palavra com a voz da sua língua. O coração da manhã guarda cada arquivo com carinho, e o filho caminha pela terra e sonha com o ferro do carro. São 1.024 arquivos, e a versão 3,5 ocupa 8 GB no disco. O pacote custa R$ 20, e o arquivo package.json lista cada dependência do projeto.",
];

/** The same cues in Latin American Spanish (#1418), with numbers, an amount and a file name; the
 * last one is longer than one model call. */
const CUES_ES: string[] = [
  "Un pedido, tres capas.",
  "En 2024, el fondo cubría US$ 250 mil por depositante.",
  "¿Por qué espera la jugada? ¡Empieza en la primera palabra de su frase, y no antes!",
  "La narración lee cada palabra con la voz de su idioma. El corazón de la mañana guarda cada archivo con cariño, y el niño camina por la calle y sueña con el perro del cerro. Son 1.024 archivos, y la versión 3,5 ocupa 8 GB en el disco. El paquete cuesta $ 20, y el archivo package.json lista cada dependencia del proyecto.",
];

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
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

const hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** A file of the release, kept in the asset cache (fetch-assets.ts). */
const raw = async (file: ModelFile): Promise<Uint8Array> =>
  new Uint8Array(await fs.readFile(cachedAsset(ASSETS, file)));

/** The release's ONNX export, kept in the asset cache. */
async function onnx(file: ModelFile, release?: string | null | undefined): Promise<Uint8Array> {
  const at = cachedAsset(ASSETS, file);
  if (!existsSync(at)) await noDownload(aulaVoiceUrl(file, release ?? AULA_VOICE_RELEASE));
  const bytes = await raw(file);
  expect(hex(bytes)).toBe(file.sha256);
  return bytes;
}

test(
  "the hosted weight files are the releases' models, and give ONNX Runtime's output",
  { timeout: 900_000 },
  async () => {
    const cases = [
      {
        name: "en",
        files: AULA_VOICE_FILES,
        weights: AULA_VOICE_WEIGHTS,
        language: "en" as const,
        cues: CUES,
        phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {}),
        onnxFile: AULA_VOICE_ONNX,
        release: undefined,
      },
      {
        name: "pt-BR",
        files: AULA_VOICE_FILES_PT,
        weights: AULA_VOICE_WEIGHTS_PT,
        language: "pt-BR" as const,
        cues: CUES_PT,
        phonemize: portuguesePhonemizer(new Set(KOKORO_VOCAB.keys()), {}),
        onnxFile: AULA_VOICE_ONNX_PT,
        release: AULA_VOICE_RELEASE_PT,
      },
      {
        name: "es-419",
        files: AULA_VOICE_FILES_ES,
        weights: AULA_VOICE_WEIGHTS_ES,
        language: "es-419" as const,
        cues: CUES_ES,
        phonemize: spanishPhonemizer(new Set(KOKORO_VOCAB.keys()), {}),
        onnxFile: AULA_VOICE_ONNX_ES,
        release: AULA_VOICE_RELEASE_ES,
      },
    ];
    for (const kase of cases) {
      const optionsOf = {
        fetch: noDownload,
        sleep: () => Promise.resolve(),
        cache: ASSETS,
        downloadTried: () => undefined,
        downloading: () => undefined,
      };
      const avw = await aulaVoiceWeightFile(capabilities, optionsOf, kase.language);
      // The conversion is deterministic: the raw files of the release give the hosted file's bytes.
      const rawModel = await raw(kase.files.model);
      const rawConfig = await raw(kase.files.config);
      const again = studentWeightFile(rawModel, rawConfig);
      expect(hex(again)).toBe(kase.weights.sha256);
      expect(hex(avw)).toBe(kase.weights.sha256);

      // Concurrent calls on a cold cache folder never race on temporary `.part` files.
      await using coldFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-cold-"));
      const cold = coldFolder.path;
      const localFetch = (): Promise<Response> =>
        Promise.resolve(
          new Response(new Uint8Array(avw), { status: 200, headers: { "Content-Length": String(avw.byteLength) } }),
        );
      const concurrent = await Promise.all(
        Array.from({ length: 6 }, () =>
          aulaVoiceWeightFile(
            capabilities,
            {
              fetch: localFetch,
              sleep: () => Promise.resolve(),
              cache: cold,
              downloadTried: () => undefined,
              downloading: () => undefined,
            },
            kase.language,
          ),
        ),
      );
      for (const built of concurrent) expect(hex(built)).toBe(kase.weights.sha256);

      const calls: number[][] = [];
      for (const text of kase.cues) {
        for (const batch of await batchesOf(kase.phonemize, text, MAX_TOKENS)) {
          calls.push([0, ...tokenize(KOKORO_VOCAB, batch).ids, 0]);
        }
      }
      expect(calls.length).toBeGreaterThan(kase.cues.length);

      ort.env.wasm.numThreads = 1;
      const model = load(avw);
      const reference = await onnx(kase.onnxFile, kase.release);
      const results = [];
      for (const parity of [true, false]) {
        model.setParity(parity);
        const session = await ort.InferenceSession.create(reference, {
          executionProviders: ["wasm"],
          graphOptimizationLevel: parity ? "disabled" : "all",
        });
        for (const ids of calls) {
          const ours = model.speak(Uint32Array.from(ids), options({}));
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
