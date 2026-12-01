// Kokoro v1.0 for the CLI: @beff/aula-narration's pipeline around one model call.
// - On Apple Silicon, the model call runs on the GPU with MLX, in the Python script
//   `narration/kokoro_mlx.py` (run with `uv run`, kept open for the life of the process): phonemes
//   and a style in, audio and durations out. MLX is approximately 5.7 times faster than the CPU.
// - Elsewhere, the model runs in this process on ONNX Runtime's CPU provider (four threads, full
//   precision): the reproducible reference.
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
  REVISION,
  speak,
  type Speech,
  voiceOf,
} from "@beff/aula-narration";

import type { FsCapability, KokoroLike, LogCapability, SpawnCapability } from "./capabilities.ts";
import { PACKAGE } from "./package.ts";
import { Parsers } from "./parsers.ts";
import { exists } from "./project.ts";
import { status } from "./process.ts";

/** One answer of the MLX runner (narration/kokoro_mlx.py): the audio (base64 of 32-bit little-endian
 * floats) and each token's duration in frames, or a failure. */
type MlxAnswer = { audio: string; durations: number[] } | { error: string };

/** The part of `fetch` that the download uses. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

/** Kokoro's threads on the CPU. */
const THREADS = 4;

/** The MLX runner's folder: a uv project (pyproject.toml, uv.lock) with kokoro_mlx.py. */
const NARRATION = fileURLToPath(new URL("narration", PACKAGE));

/** The bytes of model file `file`, downloaded into `folder` on first use. */
async function modelFile(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  folder: string,
  file: string,
): Promise<Uint8Array> {
  const destination = path.join(folder, file);
  if (exists(capabilities, destination)) return capabilities.fs.readFile(destination);
  capabilities.log.err(`Downloading ${file} of Kokoro v1.0`);
  const url = fileUrl(file);
  const response = await fetch(url, { headers: { "User-Agent": "aula" } });
  if (!response.ok) throw new Error(`Cannot download ${url}: HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = Number(response.headers.get("Content-Length") ?? 0);
  if (expected && bytes.byteLength !== expected) throw new Error(`Incomplete download of ${url}; run again to retry`);
  await capabilities.fs.mkdir(path.dirname(destination), { recursive: true });
  await capabilities.fs.writeFile(`${destination}.part`, bytes);
  await capabilities.fs.rename(`${destination}.part`, destination);
  return bytes;
}

/** The model on ONNX Runtime's CPU provider. */
async function cpuInfer(model: Uint8Array): Promise<Infer> {
  const ort = await import("onnxruntime-node");
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["cpu"],
    intraOpNumThreads: THREADS,
    interOpNumThreads: 1,
  });
  return async (ids, style, speed) => {
    const outputs = await session.run({
      input_ids: new ort.Tensor(
        "int64",
        BigInt64Array.from(ids, (id) => BigInt(id)),
        [1, ids.length],
      ),
      style: new ort.Tensor("float32", style, [1, style.length]),
      speed: new ort.Tensor("float32", new Float32Array([speed]), [1]),
    });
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

/** Kokoro with its model files in `models/`: on MLX when `mlx` (Apple Silicon), else on the
 * CPU. */
export function createKokoro(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  fetch: Fetch,
  models: string,
  mlx: boolean,
): KokoroLike {
  const folder = path.join(models, "kokoro-v1.0-timestamped", REVISION);
  const read = (file: string): Promise<Uint8Array> => modelFile(capabilities, fetch, folder, file);
  // The loaded model. A failed load (a download, the runner) leaves it empty, so the next text
  // tries again. One load runs at a time: the CLI narrates one text at a time, and `aula web`
  // queues its texts.
  let ready: ((text: string, speed: number) => Promise<Speech>) | null = null;
  const load = async (): Promise<(text: string, speed: number) => Promise<Speech>> => {
    const tokenizer = Parsers.KokoroTokenizer.parse(JSON.parse(new TextDecoder().decode(await read(FILES.tokenizer))));
    const voice = voiceOf(tokenizer, await read(FILES.voice));
    const infer = mlx
      ? await mlxInfer(capabilities, voice.vocab, path.join(models, "kokoro-v1.0", "mlx"))
      : await cpuInfer(await read(FILES.model));
    const { phonemize: espeak } = await import("phonemizer");
    const phonemize = britishPhonemizer(espeak, new Set(voice.vocab.keys()));
    return (text, speed) => speak(voice, infer, phonemize, text, speed);
  };
  return {
    backend: mlx ? "mlx (narration/kokoro_mlx.py)" : `onnxruntime-node, CPU, ${String(THREADS)} threads`,
    speak: async (text, speed) => {
      ready ??= await load();
      return ready(text, speed);
    },
  };
}
