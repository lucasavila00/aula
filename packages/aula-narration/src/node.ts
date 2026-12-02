// The parts of Kokoro v1.0 that need Node, for the aula command: the pipeline of this package
// around one model call.
// - The model files: the first use downloads the pinned files into the models folder.
// - The model call on ONNX Runtime's CPU provider (four threads, full precision). It gives the
//   same audio on each run on one machine.
// - The protocol of the MLX runner (`narration/kokoro_mlx.py` of the CLI): the CLI runs the child
//   process, and this module writes its requests and reads its answers.
// - The clock (`time`): Kokoro's duration predictor on ONNX Runtime's CPU provider, on every
//   backend.
// - The answers of the narration API of `aula web` (`POST /speak`, `POST /time`).
// - tiny-voca on ONNX Runtime's CPU provider, with dizione: its own `time` and `speak`, as every
//   narrator has. The commands use Kokoro.
// The model loads on the first text; its imports (onnxruntime-node, the eSpeak NG phonemizer,
// dizione) load only then. The caller passes in the files, the download and the MLX runner.

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { fault } from "@beff/aula/errors";

import { type Infer, type Phonemize, type Speech, type TokenBatch, tokenBatches, type Voice } from "./kokoro.ts";
import { FILES, fileUrl, type KokoroTokenizer, PREDICTOR, REVISION, voiceOf } from "./model.ts";
import { kokoroNarrator, type Narrator, type PredictorParts, type Timing, tinyVocaNarrator } from "./narrator.ts";
import { britishPhonemizer } from "./phonemize.ts";
import type { Predict } from "./predict.ts";
import type { SpeakAnswer, TimeAnswer } from "./speak.ts";
import { TINY_VOCA_FILES, TINY_VOCA_REVISION, type TinyVocaInfer, tinyVocaUrl } from "./tiny-voca.ts";

/** The file operations of the tools: a subset of `node:fs/promises`, and `existsSync`, which
 * never throws. @beff/aula-project and the CLI take the same capability. */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat"
> & {
  existsSync: typeof existsSync;
};
export type FsCapability = Capability<"fs", FsLike>;

/** The part of `fetch` that the download uses. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

/** Kokoro's threads on the CPU. */
const THREADS = 4;

/** The SHA-256 of `bytes`, in hexadecimal. */
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use. With `hash`,
 * a kept file with another SHA-256 is downloaded again, and a download with another SHA-256 is
 * an error. `downloading` gets the file name before a download. */
async function download(
  capabilities: Capabilities<FsCapability>,
  fetch: Fetch,
  downloading: (file: string) => void,
  destination: string,
  url: string,
  hash: string | null,
): Promise<Uint8Array> {
  if (capabilities.fs.existsSync(destination)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(destination));
    if (hash === null || sha256(kept) === hash) return kept;
  }
  downloading(path.basename(destination));
  const response = await fetch(url, { headers: { "User-Agent": "aula" } });
  if (!response.ok) throw new Error(`Cannot download ${url}: HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = Number(response.headers.get("Content-Length") ?? 0);
  if (expected && bytes.byteLength !== expected) throw new Error(`Incomplete download of ${url}; run again to retry`);
  if (hash !== null && sha256(bytes) !== hash) {
    fault(`the download of ${url} has the wrong SHA-256`, "run the command again; if it fails again, report it");
  }
  await capabilities.fs.mkdir(path.dirname(destination), { recursive: true });
  await capabilities.fs.writeFile(`${destination}.part`, bytes);
  await capabilities.fs.rename(`${destination}.part`, destination);
  return bytes;
}

/** A session of ONNX Runtime's CPU provider (four threads), and the tensors of a run: the token
 * ids, the style and the speed. */
async function cpuSession(model: Uint8Array): Promise<{
  run(ids: readonly number[], style: Float32Array, speed: number): Promise<Record<string, { data: unknown }>>;
}> {
  const ort = await import("onnxruntime-node");
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["cpu"],
    intraOpNumThreads: THREADS,
    interOpNumThreads: 1,
  });
  return {
    run: (ids, style, speed) =>
      session.run({
        input_ids: new ort.Tensor(
          "int64",
          BigInt64Array.from(ids, (id) => BigInt(id)),
          [1, ids.length],
        ),
        style: new ort.Tensor("float32", style, [1, style.length]),
        speed: new ort.Tensor("float32", new Float32Array([speed]), [1]),
      }),
  };
}

/** The model on ONNX Runtime's CPU provider. */
async function cpuInfer(model: Uint8Array): Promise<Infer> {
  const session = await cpuSession(model);
  return async (ids, style, speed) => {
    const outputs = await session.run(ids, style, speed);
    const waveform = outputs["waveform"]?.data;
    const durations = outputs["durations"]?.data;
    if (!(waveform instanceof Float32Array)) throw new Error("Kokoro gave no float32 waveform");
    if (!(durations instanceof Float32Array)) throw new Error("Kokoro gave no durations");
    return { audio: waveform, durations };
  };
}

/** The duration predictor on ONNX Runtime's CPU provider. */
async function cpuPredict(model: Uint8Array): Promise<Predict> {
  const session = await cpuSession(model);
  return async (ids, style, speed) => {
    const durations = (await session.run(ids, style, speed))["durations"]?.data;
    if (!(durations instanceof Float32Array)) throw new Error("Kokoro's duration predictor gave no durations");
    return durations;
  };
}

/** The British phonemizer (eSpeak NG) of the vocabulary `vocab`. */
async function phonemizer(vocab: ReadonlyMap<string, number>): Promise<Phonemize> {
  const { phonemize: espeak } = await import("phonemizer");
  return britishPhonemizer(espeak, new Set(vocab.keys()));
}

/** One answer of the MLX runner (narration/kokoro_mlx.py): the audio (base64 of 32-bit little-endian
 * floats) and each token's duration in frames, or a failure. */
type MlxAnswer = { audio: string; durations: number[] } | { error: string };

/** The protocol of the MLX runner (narration/kokoro_mlx.py), one JSON line each way: the request
 * line of one model run, and the model run of an answer line. */
export interface MlxProtocol {
  request(ids: readonly number[], style: Float32Array, speed: number): string;
  answer(line: string): { audio: Float32Array; durations: number[] };
}

/** The protocol of the MLX runner for the vocabulary `vocab`. */
export function mlxProtocol(vocab: ReadonlyMap<string, number>): MlxProtocol {
  const phonemes = new Map([...vocab].map(([phoneme, id]) => [id, phoneme]));
  return {
    request: (ids, style, speed) => {
      // The runner takes the phonemes without the pad tokens; it adds them.
      const text = ids
        .slice(1, -1)
        .map((id) => phonemes.get(id) ?? "")
        .join("");
      return JSON.stringify({ phonemes: text, style: Array.from(style), speed });
    },
    answer: (line) => {
      const answer: MlxAnswer = JSON.parse(line);
      if ("error" in answer) throw new Error(`narration/kokoro_mlx.py: ${answer.error}`);
      const bytes = Buffer.from(answer.audio, "base64");
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const audio = Float32Array.from({ length: bytes.byteLength >> 2 }, (_, i) => view.getFloat32(i * 4, true));
      return { audio, durations: answer.durations };
    },
  };
}

/** The backends of Kokoro in the CLI: MLX on Apple Silicon, else ONNX Runtime on the CPU. */
export type Backend = "mlx" | "cpu";

/** Starts the MLX runner with the weights in `folder`: the model call on MLX. */
export type StartMlx = (protocol: MlxProtocol, folder: string) => Promise<Infer>;

/** What Kokoro in Node needs besides the files. */
export interface KokoroOptions {
  /** The download of the model files. */
  fetch: Fetch;
  /** The models folder. */
  models: string;
  /** The model call: on the CPU, or on MLX with this runner. */
  backend: Backend;
  /** Starts the MLX runner (backend `mlx`). */
  mlx: StartMlx;
  /** Validates the JSON of `tokenizer.json`. */
  tokenizer: (json: unknown) => KokoroTokenizer;
  /** Called with the name of a model file before its download. */
  downloading: (file: string) => void;
}

/** The files of Kokoro in `models/`, each read on first use. */
function kokoroFiles(
  capabilities: Capabilities<FsCapability>,
  options: Pick<KokoroOptions, "fetch" | "models" | "tokenizer" | "downloading">,
): {
  vocab(this: void): Promise<ReadonlyMap<string, number>>;
  voice(this: void): Promise<Voice>;
  model(this: void): Promise<Uint8Array>;
  predictor(this: void): Promise<Uint8Array>;
} {
  const { fetch, models, downloading } = options;
  const folder = path.join(models, "kokoro-v1.0-timestamped", REVISION);
  const read = (file: string): Promise<Uint8Array> =>
    download(capabilities, fetch, downloading, path.join(folder, file), fileUrl(file), null);
  const tokenizer = async (): Promise<KokoroTokenizer> =>
    options.tokenizer(JSON.parse(new TextDecoder().decode(await read(FILES.tokenizer))));
  return {
    vocab: async () => new Map(Object.entries((await tokenizer()).model.vocab)),
    voice: async () => voiceOf(await tokenizer(), await read(FILES.voice)),
    model: () => read(FILES.model),
    predictor: () =>
      download(
        capabilities,
        fetch,
        downloading,
        path.join(models, "kokoro-v1.0-durations", PREDICTOR.sha256, PREDICTOR.file),
        PREDICTOR.url,
        PREDICTOR.sha256,
      ),
  };
}

/** The two clocks of Kokoro on the CPU: the duration predictor (the clock of every backend), and
 * the durations of the full model. The test of the same word times
 * (`packages/dev-scripts/same-times.test.ts`) compares them. */
export function kokoroClocks(
  capabilities: Capabilities<FsCapability>,
  options: Pick<KokoroOptions, "fetch" | "models" | "tokenizer" | "downloading">,
): { predictor: () => Promise<PredictorParts>; model: () => Promise<PredictorParts> } {
  const files = kokoroFiles(capabilities, options);
  const parts = async (predict: Predict): Promise<PredictorParts> => {
    const voice = await files.voice();
    return { voice, predict, phonemize: await phonemizer(voice.vocab) };
  };
  return {
    predictor: async () => parts(await cpuPredict(await files.predictor())),
    model: async () => {
      const infer = await cpuInfer(await files.model());
      return parts(async (ids, style, speed) => (await infer(ids, style, speed)).durations);
    },
  };
}

/** Kokoro's text path with no model (`tokenBatches`): the token ids of each model run of a
 * text, as `speak` and `time` make them. It reads only `tokenizer.json` of the pinned model (a
 * download on first use) and the eSpeak NG phonemizer. */
export async function kokoroTokens(
  capabilities: Capabilities<FsCapability>,
  options: Pick<KokoroOptions, "fetch" | "models" | "tokenizer" | "downloading">,
): Promise<(text: string) => Promise<TokenBatch[]>> {
  const vocab = await kokoroFiles(capabilities, options).vocab();
  const phonemize = await phonemizer(vocab);
  return (text) => tokenBatches(vocab, phonemize, text);
}

/** Kokoro on `backend`, with its model files in `models/`. Its clock is the duration predictor
 * on the CPU, on every backend. */
export function createKokoro(capabilities: Capabilities<FsCapability>, options: KokoroOptions): Narrator {
  const { models, backend } = options;
  const files = kokoroFiles(capabilities, options);
  return kokoroNarrator(
    backend,
    async () => {
      const voice = await files.voice();
      const infer =
        backend === "mlx"
          ? await options.mlx(mlxProtocol(voice.vocab), path.join(models, "kokoro-v1.0", "mlx"))
          : await cpuInfer(await files.model());
      return { voice, infer, phonemize: await phonemizer(voice.vocab) };
    },
    kokoroClocks(capabilities, options).predictor,
  );
}

/** tiny-voca's model call on ONNX Runtime's CPU provider, with one thread: the model is small. */
async function tinyVocaCpu(model: Uint8Array): Promise<TinyVocaInfer> {
  const ort = await import("onnxruntime-node");
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["cpu"],
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
  });
  const ints = (values: readonly number[]): InstanceType<typeof ort.Tensor> =>
    new ort.Tensor(
      "int64",
      BigInt64Array.from(values, (v) => BigInt(v)),
      [1, values.length],
    );
  const float = (value: number): InstanceType<typeof ort.Tensor> =>
    new ort.Tensor("float32", new Float32Array([value]), [1]);
  return async (ids, stress, voice, speed) => {
    const outputs = await session.run({
      tokens: ints(ids),
      stress: ints(stress),
      voice: new ort.Tensor("int64", BigInt64Array.from([BigInt(voice)]), [1]),
      speed: float(speed),
      pitch_shift: float(0),
      pitch_range: float(1),
    });
    const audio = outputs["audio"]?.data;
    const durations = outputs["durations"]?.data;
    if (!(audio instanceof Float32Array)) throw new Error("tiny-voca gave no float32 audio");
    if (!(durations instanceof BigInt64Array)) throw new Error("tiny-voca gave no durations");
    return { audio, durations: Array.from(durations, Number) };
  };
}

/** tiny-voca on the CPU, with its files in `models/`: the pinned ONNX export, and
 * dizione's source file (tiny-voca's GGUF file of the same revision), which dizione reads as it
 * is. The first use downloads them and checks their SHA-256. */
export function createTinyVoca(
  capabilities: Capabilities<FsCapability>,
  options: Pick<KokoroOptions, "fetch" | "models" | "downloading">,
): Narrator {
  const { fetch, models, downloading } = options;
  const folder = path.join(models, "tiny-voca", TINY_VOCA_REVISION);
  return tinyVocaNarrator("cpu", async () => {
    const { phonemizerOf } = await import("dizione");
    const { SOURCE } = await import("dizione/tables");
    const { model } = TINY_VOCA_FILES;
    const [onnx, gguf] = await Promise.all([
      download(capabilities, fetch, downloading, path.join(folder, model.path), tinyVocaUrl(model), model.sha256),
      download(
        capabilities,
        fetch,
        downloading,
        path.join(folder, "gguf", "tiny-voca-js.gguf"),
        SOURCE.url,
        SOURCE.sha256,
      ),
    ]);
    return { infer: await tinyVocaCpu(onnx), phonemize: await phonemizerOf(new Uint8Array(gguf).buffer) };
  });
}

/** The answer of `POST /speak` for `speech`. */
export function speakAnswer(speech: Speech): SpeakAnswer {
  const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
  return { sample_rate: speech.sampleRate, samples: Buffer.from(bytes).toString("base64"), words: speech.words };
}

/** The answer of `POST /time` for `timing`. */
export function timeAnswer(timing: Timing): TimeAnswer {
  return { sample_rate: timing.sampleRate, samples: timing.samples, words: timing.words };
}
