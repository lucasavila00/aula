// Kokoro v1.0 for the CLI: @beff/aula-narration's pipeline around one model call.
// - On Apple Silicon, the model call runs on the GPU with MLX, in the Python script
//   `narration/kokoro_mlx.py` (run with `uv run`, kept open for the life of the process): phonemes
//   and a style in, audio and durations out. MLX is approximately 5.7 times faster than the CPU.
// - Elsewhere, the model runs in this process on ONNX Runtime's CPU provider (four threads, full
//   precision). It gives the same audio and word times on each run on one machine.
// - The clock (`time`) is Kokoro's duration predictor on ONNX Runtime's CPU provider, on every
//   machine: the clock of `check`, `preview` and `timeline`.
// The first use downloads the pinned model files into the models folder. The model loads on
// the first text; its imports (onnxruntime-node, the eSpeak NG phonemizer) load only then.

import { Socket } from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import {
  britishPhonemizer,
  FILES,
  fileUrl,
  type Infer,
  kokoroNarrator,
  type Narrator,
  type Phonemize,
  type Predict,
  PREDICTOR,
  type PredictorParts,
  REVISION,
  type Voice,
  voiceOf,
} from "@beff/aula-narration";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { download, type Fetch } from "./models.ts";
import { PACKAGE } from "./package.ts";
import { Parsers } from "./parsers.ts";
import { status } from "./process.ts";

/** One answer of the MLX runner (narration/kokoro_mlx.py): the audio (base64 of 32-bit little-endian
 * floats) and each token's duration in frames, or a failure. */
type MlxAnswer = { audio: string; durations: number[] } | { error: string };

/** The name of the model in the download line. */
const MODEL_NAME = "Kokoro v1.0";

/** Kokoro's threads on the CPU. */
const THREADS = 4;

/** The MLX runner's folder: a uv project (pyproject.toml, uv.lock) with kokoro_mlx.py. */
const NARRATION = fileURLToPath(new URL("narration", PACKAGE));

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

/** The model on MLX: `kokoro_mlx.py` in a child process, its weights in `folder`. The child does not
 * keep this process alive while it waits for a request; it ends when this process ends. */
async function mlxInfer(
  capabilities: Capabilities<SpawnCapability>,
  vocab: ReadonlyMap<string, number>,
  folder: string,
): Promise<Infer> {
  const args = ["run", "--quiet", "--locked", "--project", NARRATION, path.join(NARRATION, "kokoro_mlx.py"), folder];
  const child = capabilities.spawn("uv", args, { stdio: ["pipe", "pipe", "inherit"] });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exit = new Promise<string>((resolve) => {
    child.on("error", (e) => {
      resolve(`cannot run uv (narration/kokoro_mlx.py): ${e.message}`);
    });
    child.on("exit", (code, signal) => {
      resolve(`narration/kokoro_mlx.py stopped: ${status({ code, signal })}`);
    });
  });
  // Keeps this process alive only while it waits for the child. The pipes are sockets.
  const pipes = [child.stdin, child.stdout].filter((pipe) => pipe instanceof Socket);
  const waiting = async <T>(f: () => Promise<T>): Promise<T> => {
    child.ref();
    for (const pipe of pipes) pipe.ref();
    try {
      return await f();
    } finally {
      child.unref();
      for (const pipe of pipes) pipe.unref();
    }
  };
  const line = async (): Promise<string> => {
    const next = await lines.next();
    if (next.done === true) throw new Error(await exit);
    return next.value;
  };
  await waiting(async () => {
    const ready = await line();
    if (ready !== "ready") throw new Error(`narration/kokoro_mlx.py: expected "ready", got ${JSON.stringify(ready)}`);
  });
  const phonemes = new Map([...vocab].map(([phoneme, id]) => [id, phoneme]));
  return (ids, style, speed) =>
    waiting(async () => {
      // The runner takes the phonemes without the pad tokens; it adds them.
      const text = ids
        .slice(1, -1)
        .map((id) => phonemes.get(id) ?? "")
        .join("");
      child.stdin.write(`${JSON.stringify({ phonemes: text, style: Array.from(style), speed })}\n`);
      const answer: MlxAnswer = JSON.parse(await line());
      if ("error" in answer) throw new Error(`narration/kokoro_mlx.py: ${answer.error}`);
      const bytes = Buffer.from(answer.audio, "base64");
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const audio = Float32Array.from({ length: bytes.byteLength >> 2 }, (_, i) => view.getFloat32(i * 4, true));
      return { audio, durations: answer.durations };
    });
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

/** The backends of Kokoro in the CLI: MLX on Apple Silicon, else ONNX Runtime on the CPU. */
export type Backend = "mlx" | "cpu";

/** The files of Kokoro in `models/`, each read on first use. */
function kokoroFiles(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): { voice(): Promise<Voice>; model(): Promise<Uint8Array>; predictor(): Promise<Uint8Array> } {
  const folder = path.join(models, "kokoro-v1.0-timestamped", REVISION);
  const read = (file: string): Promise<Uint8Array> =>
    download(capabilities, fetch, {
      destination: path.join(folder, file),
      url: fileUrl(file),
      hash: null,
      model: MODEL_NAME,
    });
  return {
    voice: async () => {
      const tokenizer = Parsers.KokoroTokenizer.parse(
        JSON.parse(new TextDecoder().decode(await read(FILES.tokenizer))),
      );
      return voiceOf(tokenizer, await read(FILES.voice));
    },
    model: () => read(FILES.model),
    predictor: () =>
      download(capabilities, fetch, {
        destination: path.join(models, "kokoro-v1.0-durations", PREDICTOR.sha256, PREDICTOR.file),
        url: PREDICTOR.url,
        hash: PREDICTOR.sha256,
        model: MODEL_NAME,
      }),
  };
}

/** The two clocks of Kokoro on the CPU, with its model files in `models/`: the duration
 * predictor (the clock of every backend), and the durations of the full model. The test of the
 * same word times (`packages/dev-scripts/same-times.test.ts`) compares them. */
export function kokoroClocks(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): { predictor: () => Promise<PredictorParts>; model: () => Promise<PredictorParts> } {
  const files = kokoroFiles(capabilities, fetch, models);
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

/** Kokoro on `backend`, with its model files in `models/`. Its clock is the duration predictor
 * on the CPU, on every backend. */
export function createKokoro(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  fetch: Fetch,
  models: string,
  backend: Backend,
): Narrator {
  const files = kokoroFiles(capabilities, fetch, models);
  return kokoroNarrator(
    backend,
    async () => {
      const voice = await files.voice();
      const infer =
        backend === "mlx"
          ? await mlxInfer(capabilities, voice.vocab, path.join(models, "kokoro-v1.0", "mlx"))
          : await cpuInfer(await files.model());
      return { voice, infer, phonemize: await phonemizer(voice.vocab) };
    },
    kokoroClocks(capabilities, fetch, models).predictor,
  );
}
