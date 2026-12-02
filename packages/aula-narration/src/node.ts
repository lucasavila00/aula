// The narrators of the aula command, with the parts that need Node: the pipelines of this package
// around one model call.
// - The model files: the first use downloads the pinned files into the models folder.
// - The token path of `aula tokens` (tokens.ts), with Kokoro v1.0's token table (vocab.ts) and
//   misaki (in the engine).
// - aula-voice on aula's engine, aula-tts (`aula-voice-tts.ts`, the model of the browser too), with
//   misaki: its own `time` and `speak`. It runs on every machine. Its weight file is made from the
//   raw model of the release (avw.ts), here and in the web app's build.
// - The answers of the narration API of `aula web` (`POST /speak`, `POST /time`).
// The model loads on the first text; its import loads only then. The caller passes in the files
// and the download.

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { fault } from "@beff/aula/errors";

import {
  AULA_VOICE_FILES,
  AULA_VOICE_RELEASE,
  AULA_VOICE_WEIGHTS,
  aulaVoiceUrl,
  type ModelFile,
} from "./aula-voice.ts";
import { studentWeightFile } from "./avw.ts";
import { aulaVoiceNarrator, type Narrator, type Timing } from "./narrator.ts";
import { britishPhonemizer } from "./phonemize.ts";
import type { SpeakAnswer, TimeAnswer } from "./speak.ts";
import { type Speech, type TokenBatch, tokenBatches } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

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

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use. A kept file
 * with another SHA-256 than `hash` is downloaded again, and a download with another SHA-256 is an
 * error. `downloading` gets the file name before a download. */
async function download(
  capabilities: Capabilities<FsCapability>,
  fetch: Fetch,
  downloading: (file: string) => void,
  destination: string,
  url: string,
  hash: string,
): Promise<Uint8Array> {
  if (capabilities.fs.existsSync(destination)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(destination));
    if (sha256(kept) === hash) return kept;
  }
  downloading(path.basename(destination));
  const response = await fetch(url, { headers: { "User-Agent": "aula" } });
  if (!response.ok) throw new Error(`Cannot download ${url}: HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = Number(response.headers.get("Content-Length") ?? 0);
  if (expected && bytes.byteLength !== expected) throw new Error(`Incomplete download of ${url}; run again to retry`);
  if (sha256(bytes) !== hash) {
    fault(`the download of ${url} has the wrong SHA-256`, "run the command again; if it fails again, report it");
  }
  await capabilities.fs.mkdir(path.dirname(destination), { recursive: true });
  await capabilities.fs.writeFile(`${destination}.part`, bytes);
  await capabilities.fs.rename(`${destination}.part`, destination);
  return bytes;
}

/** What the narrator in Node needs besides the files. */
export interface NarratorOptions {
  /** The download of the model files. */
  fetch: Fetch;
  /** The models folder. */
  models: string;
  /** Called with the name of a model file before its download. */
  downloading: (file: string) => void;
}

/** The phonemizer of the narrator and of the token path: misaki, in the engine, with Kokoro's
 * token table. */
const phonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));

/** The token path with no model (`tokenBatches`): the token ids of each model run of a text, with
 * Kokoro v1.0's token table and misaki (in the engine). */
export function textTokens(): (text: string) => Promise<TokenBatch[]> {
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** The folder of the models folder that keeps the files of the pinned release. */
export const aulaVoiceFolder = (models: string): string => path.join(models, "aula-voice", AULA_VOICE_RELEASE);

/** The engine's weight file of aula-voice, kept in `models/aula-voice/<release>/`. On first use it
 * downloads the raw model of the release (model.safetensors and config.json), checks their SHA-256,
 * makes the weight file (`studentWeightFile`), checks its SHA-256 and keeps it. The CLI and the web
 * app's build (aula-app's vite.ts) get it here. */
export async function aulaVoiceWeightFile(
  capabilities: Capabilities<FsCapability>,
  options: NarratorOptions,
): Promise<Uint8Array> {
  const { fetch, models, downloading } = options;
  const folder = aulaVoiceFolder(models);
  const destination = path.join(folder, AULA_VOICE_WEIGHTS.path);
  if (capabilities.fs.existsSync(destination)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(destination));
    if (sha256(kept) === AULA_VOICE_WEIGHTS.sha256) return kept;
  }
  const { model, config } = AULA_VOICE_FILES;
  const raw = (file: ModelFile): Promise<Uint8Array> =>
    download(capabilities, fetch, downloading, path.join(folder, file.path), aulaVoiceUrl(file), file.sha256);
  const avw = studentWeightFile(await raw(model), await raw(config));
  if (sha256(avw) !== AULA_VOICE_WEIGHTS.sha256) {
    fault("the weight file made from aula-voice's release has the wrong SHA-256", "report it");
  }
  await capabilities.fs.writeFile(`${destination}.part`, avw);
  await capabilities.fs.rename(`${destination}.part`, destination);
  return avw;
}

/** aula-voice on aula-tts, with its files in `models/aula-voice/<release>/` (`aulaVoiceWeightFile`).
 * The browser runs the same engine on the same weight file, so both give the same word times. */
export function createAulaVoice(capabilities: Capabilities<FsCapability>, options: NarratorOptions): Narrator {
  return aulaVoiceNarrator("wasm", async () => {
    const { aulaVoiceModel } = await import("./aula-voice-tts.ts");
    return { model: await aulaVoiceModel(await aulaVoiceWeightFile(capabilities, options)), phonemize };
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
