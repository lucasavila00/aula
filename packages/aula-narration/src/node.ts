// The narrators of the aula command, with the parts that need Node: the pipelines of this package
// around one model call.
// - The model files: the first use downloads the pinned files into the models folder.
// - The token path of `aula tokens` (tokens.ts), with Kokoro v1.0's token table and eSpeak NG.
// - tiny-voca on ONNX Runtime Web's WebAssembly backend (`tiny-voca-wasm.ts`, the model call of
//   the browser too), with dizione: its own `time` and `speak`. It runs on every machine.
// - The answers of the narration API of `aula web` (`POST /speak`, `POST /time`).
// The model loads on the first text; its imports (ONNX Runtime Web, the eSpeak NG phonemizer,
// dizione) load only then. The caller passes in the files and the download.

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { fault } from "@beff/aula/errors";

import { type Narrator, type Timing, tinyVocaNarrator } from "./narrator.ts";
import { britishPhonemizer } from "./phonemize.ts";
import type { SpeakAnswer, TimeAnswer } from "./speak.ts";
import { TINY_VOCA_FILES, TINY_VOCA_REVISION, tinyVocaUrl } from "./tiny-voca.ts";
import {
  type KokoroTokenizer,
  type Phonemize,
  type Speech,
  TOKEN_TABLE,
  type TokenBatch,
  tokenBatches,
} from "./tokens.ts";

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

/** What the narrators in Node need besides the files. */
export interface NarratorOptions {
  /** The download of the model files. */
  fetch: Fetch;
  /** The models folder. */
  models: string;
  /** Called with the name of a model file before its download. */
  downloading: (file: string) => void;
}

/** What the token path in Node needs besides the files. */
export interface TokensOptions extends NarratorOptions {
  /** Validates the JSON of `tokenizer.json`. */
  tokenizer: (json: unknown) => KokoroTokenizer;
}

/** The token path with no model (`tokenBatches`): the token ids of each model run of a text. It
 * reads only Kokoro v1.0's token table (`tokenizer.json`, a download on first use) and the eSpeak
 * NG phonemizer. */
export async function textTokens(
  capabilities: Capabilities<FsCapability>,
  options: TokensOptions,
): Promise<(text: string) => Promise<TokenBatch[]>> {
  const { fetch, models, downloading } = options;
  const file = path.join(models, TOKEN_TABLE.path);
  const bytes = await download(capabilities, fetch, downloading, file, TOKEN_TABLE.url, null);
  const vocab = new Map(Object.entries(options.tokenizer(JSON.parse(new TextDecoder().decode(bytes))).model.vocab));
  const phonemize = await phonemizer(vocab);
  return (text) => tokenBatches(vocab, phonemize, text);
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
