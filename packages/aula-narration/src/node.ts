// The narrators of the aula command, with the parts that need Node: the pipelines of this package
// around one model call.
// - The model files: the first use downloads the pinned files into the models folder.
// - Kokoro v1.0 on MLX (Apple Silicon only): the protocol of the MLX runner
//   (`narration/kokoro_mlx.py` of the CLI). The CLI runs the child process, and this module writes
//   its requests and reads its answers. The runner gives the speech, and the clock (`time`): the
//   model stops after its duration predictor.
// - tiny-voca on ONNX Runtime Web's WebAssembly backend (`tiny-voca-wasm.ts`, the model call of
//   the browser too), with dizione: its own `time` and `speak`. It runs on every machine.
// - The answers of the narration API of `aula web` (`POST /speak`, `POST /time`).
// The model loads on the first text; its imports (ONNX Runtime Web, the eSpeak NG phonemizer,
// dizione) load only then. The caller passes in the files, the download and the MLX runner.

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { fault } from "@beff/aula/errors";

import { type Infer, type Phonemize, type Speech, type TokenBatch, tokenBatches, type Voice } from "./kokoro.ts";
import { FILES, fileUrl, type KokoroTokenizer, REVISION, voiceOf } from "./model.ts";
import { kokoroNarrator, type Narrator, once, type Timing, tinyVocaNarrator } from "./narrator.ts";
import { britishPhonemizer } from "./phonemize.ts";
import type { Predict } from "./predict.ts";
import type { SpeakAnswer, TimeAnswer } from "./speak.ts";
import { TINY_VOCA_FILES, TINY_VOCA_REVISION, tinyVocaUrl } from "./tiny-voca.ts";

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

/** The British phonemizer (eSpeak NG) of the vocabulary `vocab`. */
async function phonemizer(vocab: ReadonlyMap<string, number>): Promise<Phonemize> {
  const { phonemize: espeak } = await import("phonemizer");
  return britishPhonemizer(espeak, new Set(vocab.keys()));
}

/** One answer of the MLX runner (narration/kokoro_mlx.py): the speech (the audio as base64 of
 * 32-bit little-endian floats, and each token's whole frames), the clock (each token's frames,
 * before the rounding), or a failure. */
type MlxAnswer = { audio: string; durations: number[] } | { durations: number[] } | { error: string };

/** The protocol of the MLX runner (narration/kokoro_mlx.py), one JSON line each way: the request
 * line of one model run, with `time` true for the clock (the duration predictor only), and the
 * answer line of each kind of request. */
export interface MlxProtocol {
  request(ids: readonly number[], style: Float32Array, speed: number, time: boolean): string;
  speech(line: string): { audio: Float32Array; durations: number[] };
  durations(line: string): number[];
}

/** The answer of `line`, or the runner's error. */
function mlxAnswer(line: string): Exclude<MlxAnswer, { error: string }> {
  const answer: MlxAnswer = JSON.parse(line);
  if ("error" in answer) throw new Error(`narration/kokoro_mlx.py: ${answer.error}`);
  return answer;
}

/** The protocol of the MLX runner for the vocabulary `vocab`. */
export function mlxProtocol(vocab: ReadonlyMap<string, number>): MlxProtocol {
  const phonemes = new Map([...vocab].map(([phoneme, id]) => [id, phoneme]));
  return {
    request: (ids, style, speed, time) => {
      // The runner takes the phonemes without the pad tokens; it adds them.
      const text = ids
        .slice(1, -1)
        .map((id) => phonemes.get(id) ?? "")
        .join("");
      return JSON.stringify({ phonemes: text, style: Array.from(style), speed, time });
    },
    speech: (line) => {
      const answer = mlxAnswer(line);
      if (!("audio" in answer)) throw new Error("narration/kokoro_mlx.py gave no audio");
      const bytes = Buffer.from(answer.audio, "base64");
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const audio = Float32Array.from({ length: bytes.byteLength >> 2 }, (_, i) => view.getFloat32(i * 4, true));
      return { audio, durations: answer.durations };
    },
    durations: (line) => mlxAnswer(line).durations,
  };
}

/** The MLX runner, started: it sends one request line and gives its answer line. */
export type MlxLine = (request: string) => Promise<string>;

/** Starts the MLX runner with the weights in `folder`. */
export type StartMlx = (folder: string) => Promise<MlxLine>;

/** What the narrators in Node need besides the files. */
export interface NarratorOptions {
  /** The download of the model files. */
  fetch: Fetch;
  /** The models folder. */
  models: string;
  /** Called with the name of a model file before its download. */
  downloading: (file: string) => void;
}

/** What Kokoro in Node needs besides the files. */
export interface KokoroOptions extends NarratorOptions {
  /** Starts the MLX runner. */
  mlx: StartMlx;
  /** Validates the JSON of `tokenizer.json`. */
  tokenizer: (json: unknown) => KokoroTokenizer;
}

/** `line` with one request at a time: the runner answers its requests in order. */
function inTurn(line: MlxLine): MlxLine {
  // The turn of the request that came last: it resolves when that request has its answer or fails.
  let turn: Promise<void> = Promise.resolve();
  return async (request) => {
    const before = turn;
    const { promise, resolve: done } = Promise.withResolvers<void>();
    turn = promise;
    await before;
    try {
      return await line(request);
    } finally {
      done();
    }
  };
}

/** The tokenizer of Kokoro (`tokenizer.json`) and its voice file, from `models/`: each read on
 * first use. */
function kokoroFiles(
  capabilities: Capabilities<FsCapability>,
  options: Pick<KokoroOptions, "fetch" | "models" | "tokenizer" | "downloading">,
): { tokenizer(this: void): Promise<KokoroTokenizer>; voice(this: void): Promise<Uint8Array> } {
  const { fetch, models, downloading } = options;
  const folder = path.join(models, "kokoro-v1.0-timestamped", REVISION);
  const read = (file: string): Promise<Uint8Array> =>
    download(capabilities, fetch, downloading, path.join(folder, file), fileUrl(file), null);
  return {
    tokenizer: async () => options.tokenizer(JSON.parse(new TextDecoder().decode(await read(FILES.tokenizer)))),
    voice: () => read(FILES.voice),
  };
}

/** Kokoro's text path with no model (`tokenBatches`): the token ids of each model run of a
 * text, as `speak` and `time` make them. It reads only `tokenizer.json` of the pinned model (a
 * download on first use) and the eSpeak NG phonemizer. */
export async function kokoroTokens(
  capabilities: Capabilities<FsCapability>,
  options: Pick<KokoroOptions, "fetch" | "models" | "tokenizer" | "downloading">,
): Promise<(text: string) => Promise<TokenBatch[]>> {
  const vocab = new Map(Object.entries((await kokoroFiles(capabilities, options).tokenizer()).model.vocab));
  const phonemize = await phonemizer(vocab);
  return (text) => tokenBatches(vocab, phonemize, text);
}

/** Kokoro on MLX, in parts: the voice and the phonemizer, the model call (the speech) and the
 * duration predictor (the clock). One runner gives both; it starts on the first text. The test of
 * the same word times (`packages/dev-scripts/same-times.test.ts`) compares the two. */
export function kokoroMlx(
  capabilities: Capabilities<FsCapability>,
  options: KokoroOptions,
): () => Promise<{ voice: Voice; phonemize: Phonemize; infer: Infer; predict: Predict }> {
  const files = kokoroFiles(capabilities, options);
  return once(async () => {
    const voice = voiceOf(await files.tokenizer(), await files.voice());
    const protocol = mlxProtocol(voice.vocab);
    const line = inTurn(await options.mlx(path.join(options.models, "kokoro-v1.0", "mlx")));
    return {
      voice,
      phonemize: await phonemizer(voice.vocab),
      infer: async (ids, style, speed) => protocol.speech(await line(protocol.request(ids, style, speed, false))),
      predict: async (ids, style, speed) => protocol.durations(await line(protocol.request(ids, style, speed, true))),
    };
  });
}

/** Kokoro on MLX (Apple Silicon only), with its files in `models/`: the speech, and the clock of
 * its duration predictor. */
export function createKokoro(capabilities: Capabilities<FsCapability>, options: KokoroOptions): Narrator {
  const parts = kokoroMlx(capabilities, options);
  return kokoroNarrator("mlx", parts, parts);
}

/** tiny-voca on WebAssembly, with its files in `models/`: the pinned ONNX export, and
 * dizione's source file (tiny-voca's GGUF file of the same revision), which dizione reads as it
 * is. The first use downloads them and checks their SHA-256. The browser runs the same model
 * call, so both give the same word times. */
export function createTinyVoca(capabilities: Capabilities<FsCapability>, options: NarratorOptions): Narrator {
  const { fetch, models, downloading } = options;
  const folder = path.join(models, "tiny-voca", TINY_VOCA_REVISION);
  return tinyVocaNarrator("wasm", async () => {
    const { wasmInfer } = await import("./tiny-voca-wasm.ts");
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
    // One thread: the model is small, and more threads need worker threads.
    return { infer: await wasmInfer(onnx, 1), phonemize: await phonemizerOf(new Uint8Array(gguf).buffer) };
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
