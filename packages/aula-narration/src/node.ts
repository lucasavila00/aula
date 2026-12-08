// aula-voice in Node, for the aula command, with the parts that need Node:
// - The model files: the first use downloads the pinned files into the models folder and checks
//   their SHA-256.
// - The token path of `aula tokens` (tokens.ts), with Kokoro v1.0's token table (vocab.ts) and
//   misaki (in the engine).
// - aula-voice on aula's engine, aula-tts (`aula-voice-tts.ts`, the model of the browser too), with
//   misaki: `speak` for `aula export`, and `time` for the commands that draw with no audio. Its
//   weight file is made from the raw model of the release (avw.ts). `aula web` serves it to its
//   page, which narrates in the browser.
// - The cue task (cue-task.ts, `CUE_TASK`): one cue on a worker of aula's worker pool, with the
//   narrator of that worker.
// The model loads on the first text; its import loads only then. The caller passes in the files
// and the download.

import { createHash } from "node:crypto";
import type { existsSync, readFileSync, statSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import type { Voice } from "@beff/aula-core";
import { type Either, fault } from "@beff/aula-core/errors";

import {
  AULA_VOICE_FILES,
  AULA_VOICE_RELEASE,
  AULA_VOICE_WEIGHTS,
  aulaVoiceUrl,
  type ModelFile,
} from "./aula-voice.ts";
import { MUSIC_RELEASE, musicUrl, type StemFile, stemSamples } from "./music.ts";
import { studentWeightFile } from "./avw.ts";
import {
  type Narrator,
  narratorsOf,
  type NarratorParts,
  type Narrators,
  phonemize,
  type VoiceDownload,
} from "./narrator.ts";
import { type PinnedFile, VOICES } from "./voices.ts";
import { type TokenBatch, tokenBatches } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

export type { Narrator, Narrators } from "./narrator.ts";

/** The file operations of the tools: a subset of `node:fs/promises`, and `existsSync`, which
 * never throws, with `statSync` and `readFileSync` (the header of a clip, which a check reads
 * in one synchronous call). @beff/aula-project and the CLI take the same capability. */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat"
> & {
  existsSync: typeof existsSync;
  statSync: typeof statSync;
  readFileSync: typeof readFileSync;
};
export type FsCapability = Capability<"fs", FsLike>;

/** The part of `fetch` that the download uses. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

/** The SHA-256 of `bytes`, in hexadecimal. */
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** Writes `bytes` to `destination` atomically through a unique sibling temporary folder, so
 * concurrent processes never race on one `.part` path. */
async function writeAtomic(
  capabilities: Capabilities<FsCapability>,
  destination: string,
  bytes: Uint8Array,
): Promise<void> {
  const folder = path.dirname(destination);
  await capabilities.fs.mkdir(folder, { recursive: true });
  const work = await capabilities.fs.mkdtemp(path.join(folder, `.${path.basename(destination)}.`));
  try {
    const staged = path.join(work, path.basename(destination));
    await capabilities.fs.writeFile(staged, bytes);
    await capabilities.fs.rename(staged, destination);
  } finally {
    await capabilities.fs.rm(work, { recursive: true, force: true });
  }
}

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use. A kept file
 * with another SHA-256 than `hash` is downloaded again. A download with an HTTP error, another
 * size or another SHA-256 is a Left: a voice file reports it as `voice-download`. `downloading`
 * gets the file name before a download. */
async function download(
  capabilities: Capabilities<FsCapability>,
  fetch: Fetch,
  downloading: (file: string) => void,
  destination: string,
  url: string,
  hash: string,
): Promise<Either<VoiceDownload, Uint8Array>> {
  if (capabilities.fs.existsSync(destination)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(destination));
    if (sha256(kept) === hash) return { _tag: "Right", right: kept };
  }
  downloading(path.basename(destination));
  const response = await fetch(url, { headers: { "User-Agent": "aula" } });
  const failed = (status: number | null, reason: string): Either<VoiceDownload, Uint8Array> => ({
    _tag: "Left",
    left: { url, status, reason },
  });
  if (!response.ok) return failed(response.status, `HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = Number(response.headers.get("Content-Length") ?? 0);
  if (expected && bytes.byteLength !== expected)
    return failed(null, "the download is not complete; run again to retry");
  if (sha256(bytes) !== hash) return failed(null, "the download has the wrong SHA-256");
  await writeAtomic(capabilities, destination, bytes);
  return { _tag: "Right", right: bytes };
}

/** The bytes of `got`, or the error of its failed download. */
function bytesOf(got: Either<VoiceDownload, Uint8Array>): Uint8Array {
  if (got._tag === "Right") return got.right;
  const { url, reason } = got.left;
  return fault(`cannot download ${url}: ${reason}`, "run the command again; if it fails again, report it");
}

/** What aula-voice in Node needs besides the files. */
export interface AulaVoiceOptions {
  /** The download of the model files. */
  fetch: Fetch;
  /** The models folder. */
  models: string;
  /** Called with the name of a model file before its download. */
  downloading: (file: string) => void;
}

/** The token path with no model (`tokenBatches`): the token ids of each model run of a text, with
 * Kokoro v1.0's token table and misaki (in the engine). */
export function textTokens(): (text: string) => Promise<TokenBatch[]> {
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** The folder of the models folder that keeps the files of the pinned release. */
export const aulaVoiceFolder = (models: string): string => path.join(models, "aula-voice", AULA_VOICE_RELEASE);

/** The engine's weight file of aula-voice, kept in `models/aula-voice/<release>/`. On first use it
 * downloads the raw model of the release (`model.safetensors` and `config.json`),
 * checks their SHA-256, makes the weight file (`studentWeightFile`), checks its SHA-256 and keeps
 * it. A Left is a raw file that could not be had. */
async function aulaVoiceWeights(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
): Promise<Either<VoiceDownload, Uint8Array>> {
  const { fetch, models, downloading } = options;
  const folder = aulaVoiceFolder(models);
  const destination = path.join(folder, AULA_VOICE_WEIGHTS.path);
  if (capabilities.fs.existsSync(destination)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(destination));
    if (sha256(kept) === AULA_VOICE_WEIGHTS.sha256) return { _tag: "Right", right: kept };
  }
  const { model, config } = AULA_VOICE_FILES;
  const raw = (file: ModelFile): Promise<Either<VoiceDownload, Uint8Array>> =>
    download(capabilities, fetch, downloading, path.join(folder, file.path), aulaVoiceUrl(file), file.sha256);
  const rawModel = await raw(model);
  if (rawModel._tag === "Left") return rawModel;
  const rawConfig = await raw(config);
  if (rawConfig._tag === "Left") return rawConfig;
  const avw = studentWeightFile(rawModel.right, rawConfig.right);
  if (sha256(avw) !== AULA_VOICE_WEIGHTS.sha256) {
    fault("the weight file made from aula-voice's release has the wrong SHA-256", "report it");
  }
  await writeAtomic(capabilities, destination, avw);
  return { _tag: "Right", right: avw };
}

/** The engine's weight file of aula-voice (`aulaVoiceWeights`): the CLI and the web app's build
 * (aula-app's vite.ts) get it here. A file that cannot be had is an error. */
export async function aulaVoiceWeightFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
): Promise<Uint8Array> {
  return bytesOf(await aulaVoiceWeights(capabilities, options));
}

/** The bytes of the pinned file `file` of a voice, kept at `models/<file.path>`. */
function voiceFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  file: PinnedFile,
): Promise<Either<VoiceDownload, Uint8Array>> {
  const destination = path.join(options.models, file.path);
  return download(capabilities, options.fetch, options.downloading, destination, file.url, file.sha256);
}

/** The files that a narrator of a voice needs (`NarratorParts`), from the models folder. */
export function narratorParts(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): NarratorParts {
  return {
    aulaVoice: () => aulaVoiceWeightFile(capabilities, options),
    file: async (file) => bytesOf(await voiceFile(capabilities, options, file)),
    phonon: async () => {
      // The one-thread build with SIMD (no Relaxed SIMD: it can give other bits on another CPU).
      const runtime = await import("phonon-tts/raw");
      const wasm = createRequire(import.meta.url).resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm");
      await runtime.default({ module_or_path: await capabilities.fs.readFile(wasm) });
      return runtime;
    },
  };
}

/** The files of `voice` in the models folder (`Narrators.files`): aula-voice's weight file, and
 * each file of the voice's entry that aula-voice's weight file does not stand for. */
export async function voiceFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  voice: Voice,
): Promise<Either<VoiceDownload, void>> {
  const weights = await aulaVoiceWeights(capabilities, options);
  if (weights._tag === "Left") return weights;
  const entry = VOICES[voice];
  if (entry.family !== "aula-voice") {
    for (const file of entry.files) {
      const got = await voiceFile(capabilities, options, file);
      if (got._tag === "Left") return got;
    }
  }
  return { _tag: "Right", right: undefined };
}

/** The folder of the models folder that keeps the stems of the pinned music release. */
export const musicFolder = (models: string): string => path.join(models, "aula-ost", MUSIC_RELEASE);

/** The bytes of the stem files `files` of the pinned release of aula-ost, kept in
 * `models/aula-ost/<release>/`: downloaded on first use, and each one checked by its SHA-256. */
export async function musicStemFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Uint8Array[]> {
  const folder = musicFolder(options.models);
  const got = await Promise.all(
    files.map((file) =>
      download(
        capabilities,
        options.fetch,
        options.downloading,
        path.join(folder, file.path),
        musicUrl(file),
        file.sha256,
      ),
    ),
  );
  return got.map(bytesOf);
}

/** The samples of the stem files `files` (`musicStemFiles`), checked as stems of the library. */
export async function musicStems(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Int16Array[]> {
  const bytes = await musicStemFiles(capabilities, options, files);
  return bytes.map((b, i) => stemSamples(b, files[i]?.path ?? ""));
}

/** The narrators of each voice, with their files in the models folder (`narratorParts`): one
 * narrator for each voice, made on first use. Each model loads on its first cue. The browser runs
 * the same code on the same files (`narrator`), so both give the same audio and word times. */
export function narrators(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): Narrators {
  return {
    ...narratorsOf(narratorParts(capabilities, options)),
    files: (voice) => voiceFiles(capabilities, options, voice),
  };
}

/** aula-voice in Node: the narrator of `narrators(…).of("aula-voice")`. */
export function aulaVoice(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): Narrator {
  return narrators(capabilities, options).of("aula-voice");
}

/** The module of the cue task (cue-task.ts) for aula's worker pool: the source in a checkout, the
 * compiled file next to the chunk of this module in the CLI's bundle. */
export const CUE_TASK = new URL(import.meta.url.endsWith(".ts") ? "cue-task.ts" : "cue-task.js", import.meta.url);
