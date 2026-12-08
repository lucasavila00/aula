// aula-voice in Node, for the aula command, with the parts that need Node:
// - The asset cache: the first use downloads each pinned file from its host into the cache
//   (`<cache>/<sha256>/<file>`, the layout of the hosts) and checks its SHA-256.
// - The token path of `aula tokens` (tokens.ts), with Kokoro v1.0's token table (vocab.ts) and
//   misaki (in the engine).
// - aula-voice on aula's engine, aula-tts (`aula-voice-tts.ts`, the model of the browser too), with
//   misaki: `speak` for `aula export`, and `time` for the commands that draw with no audio. Its
//   weight file comes from `AULA_VOICE_HOST`. `aula web` serves it to its page, which narrates in
//   the browser.
// - The cue task (cue-task.ts, `CUE_TASK`): one cue on a worker of aula's worker pool, with the
//   narrator of that worker.
// The model loads on the first text; its import loads only then. The caller passes in the files
// and the download.

import { createHash } from "node:crypto";
import type { existsSync, readFileSync, statSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { fault } from "@beff/aula-core/errors";

import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import { AULA_VOICE_HOST, AULA_VOICE_WEIGHTS } from "./aula-voice.ts";
import { MUSIC_HOST, type StemFile, stemSamples } from "./music.ts";
import { type AulaVoice, narratorOf, phonemize } from "./narrator.ts";
import { type TokenBatch, tokenBatches } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

export type { AulaVoice } from "./narrator.ts";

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
  await writeAtomic(capabilities, destination, bytes);
  return bytes;
}

/** What aula-voice in Node needs besides the files. */
export interface AulaVoiceOptions {
  /** The download of the pinned files. */
  fetch: Fetch;
  /** The asset cache (`assetCache`). */
  cache: string;
  /** Called with the name of a file before its download. */
  downloading: (file: string) => void;
}

/** The asset cache of aula, from the environment `env` and the home folder `home`: `AULA_CACHE`,
 * or `~/.cache/aula/assets`. */
export const assetCache = (env: Readonly<Record<string, string | undefined>>, home: string): string =>
  env["AULA_CACHE"] ?? path.join(home, ".cache/aula/assets");

/** The place of `file` in the asset cache `cache`: `<cache>/<sha256>/<file>`. */
export const cachedAsset = (cache: string, file: AssetFile): string => path.join(cache, assetPath(file));

/** The bytes of `file` from `host`, kept in the asset cache: downloaded only when it is missing
 * there, and checked by its SHA-256. */
function hostedFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  host: string,
  file: AssetFile,
): Promise<Uint8Array> {
  const destination = cachedAsset(options.cache, file);
  return download(capabilities, options.fetch, options.downloading, destination, assetUrl(host, file), file.sha256);
}

/** The token path with no model (`tokenBatches`): the token ids of each model run of a text, with
 * Kokoro v1.0's token table and misaki (in the engine). */
export function textTokens(): (text: string) => Promise<TokenBatch[]> {
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** The engine's weight file of aula-voice (`AULA_VOICE_WEIGHTS`), from `AULA_VOICE_HOST` through
 * the asset cache. The CLI gets it here. */
export function aulaVoiceWeightFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
): Promise<Uint8Array> {
  return hostedFile(capabilities, options, AULA_VOICE_HOST, AULA_VOICE_WEIGHTS);
}

/** The bytes of the stem files `files`, from `MUSIC_HOST` through the asset cache. */
export function musicStemFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Uint8Array[]> {
  return Promise.all(files.map((file) => hostedFile(capabilities, options, MUSIC_HOST, file)));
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

/** aula-voice on aula-tts, with its weight file from the asset cache (`aulaVoiceWeightFile`).
 * The model loads on the first text. The browser runs the same engine on the same weight file
 * (`narratorOf`), so both give the same audio and the same word times. */
export function aulaVoice(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): AulaVoice {
  return narratorOf(() => aulaVoiceWeightFile(capabilities, options));
}

/** The module of the cue task (cue-task.ts) for aula's worker pool: the source in a checkout, the
 * compiled file next to the chunk of this module in the CLI's bundle. */
export const CUE_TASK = new URL(import.meta.url.endsWith(".ts") ? "cue-task.ts" : "cue-task.js", import.meta.url);
