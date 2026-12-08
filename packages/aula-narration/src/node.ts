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
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { fault, type Either } from "@beff/aula-core/errors";
import { initG2p } from "@beff/aula-core/run";

import {
  AULA_VOICE_FILES,
  AULA_VOICE_RELEASE,
  AULA_VOICE_WEIGHTS,
  type AulaVoiceParts,
  aulaVoiceUrl,
  type ModelFile,
  type NoSpokenKind,
  speakAulaVoice,
  timeAulaVoice,
  tryTimeAulaVoice,
  type Timing,
} from "./aula-voice.ts";
import { MUSIC_RELEASE, musicUrl, type StemFile, stemSamples } from "./music.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import { studentWeightFile } from "./avw.ts";
import { britishPhonemizer } from "./phonemize.ts";
import { type Speech, type TokenBatch, tokenBatches } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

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
 * downloads the raw model of the release (`model.safetensors` and `config.json`),
 * checks their SHA-256, makes the weight file (`studentWeightFile`), checks its SHA-256 and keeps
 * it. The CLI and the web app's build (aula-app's vite.ts) get it here. */
export async function aulaVoiceWeightFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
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
  await writeAtomic(capabilities, destination, avw);
  return avw;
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
  return Promise.all(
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

/** aula-voice in Node: the speech of a text, and its clock with no audio. */
export interface AulaVoice {
  /** The audio and the word times of `words` (the words of a cue, `ScriptCue.words`). */
  speak(words: readonly string[]): Promise<Speech>;
  /** The word times and the length of `words`, with no audio: the clock of `speak`. */
  time(words: readonly string[]): Promise<Timing>;
  /** Like `time`, as an Either: `Left` when the cue has no phonemes or no spoken sound. `aula
   * check` branches on this so it can report `cue-no-spoken` without a catch. Pass diy
   * `runStorage` so G2P of the same cue text can reuse a pure in-memory value. */
  tryTime(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
  ): Promise<Either<NoSpokenKind, Timing>>;
}

/** aula-voice on aula-tts, with its files in `models/aula-voice/<release>/` (`aulaVoiceWeightFile`).
 * The model loads on the first text. The browser runs the same engine on the same weight file, so
 * both give the same word times. */
export function aulaVoice(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): AulaVoice {
  let loading: Promise<AulaVoiceParts> | null = null;
  const parts = (): Promise<AulaVoiceParts> =>
    (loading ??= (async () => {
      const { aulaVoiceModel } = await import("./aula-voice-tts.ts");
      // `tryTime` reads the G2P of the cue from the engine: its data loads with the model.
      await initG2p();
      return { model: await aulaVoiceModel(await aulaVoiceWeightFile(capabilities, options)), phonemize };
    })());
  return {
    speak: async (words) => speakAulaVoice(await parts(), words),
    time: async (words) => timeAulaVoice(await parts(), words),
    tryTime: async (runStorage, words) => tryTimeAulaVoice(runStorage, await parts(), words),
  };
}

/** The module of the cue task (cue-task.ts) for aula's worker pool: the source in a checkout, the
 * compiled file next to the chunk of this module in the CLI's bundle. */
export const CUE_TASK = new URL(import.meta.url.endsWith(".ts") ? "cue-task.ts" : "cue-task.js", import.meta.url);
