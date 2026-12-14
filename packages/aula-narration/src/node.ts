// aula-voice in Node, for the aula command, with the parts that need Node:
// - The asset cache: the first use downloads each pinned file from its host into the cache
//   (`<cache>/<sha256>/<file>`, the layout of the hosts) and checks its SHA-256.
// - The token path of `aula tokens` (tokens.ts), with Kokoro v1.0's token table (vocab.ts) and
//   misaki (in the engine).
// - aula-voice on aula's engine, aula-tts (`aula-voice-tts.ts`, the model of the browser too), with
//   misaki: `speak` for `aula export`, and `time` for the commands that draw with no sound. Its
//   weight file comes from `AULA_VOICE_HOST`. `aula web` serves it to its page, which narrates in
//   the browser.
// - The cue task (cue-task.ts, `CUE_TASK`): one cue on a worker of aula's worker pool, with the
//   narrator of that worker.
// - The kept cue times (`keptCueTimes`): the result of timing a cue, kept between runs of one aula
//   install.
// The model loads on the first text; its import loads only then. The caller passes in the files
// and the download.

import { createHash } from "node:crypto";
import type { existsSync, readFileSync, statSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { type Lexicon, type NarrationLanguage, type Voice } from "@beff/aula-core";
import { type Either, fault, inStep } from "@beff/aula-core/errors";

import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import { aulaVoiceOf, languagePipe, type NoSpokenKind, type Timing } from "./aula-voice.ts";
import { MUSIC_HOST, type StemFile, stemSamples } from "./music.ts";
import { type Narrator, narratorsOf, type NarratorParts, type Narrators, type VoiceDownload } from "./narrator.ts";
import { describeDecodeErrors, Parsers } from "./parsers.ts";
import { type PinnedFile, voiceFiles as pinnedVoiceFiles } from "./voices.ts";
import { type TokenBatch, tokenBatches } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

export type { Narrator, Narrators } from "./narrator.ts";

/** The file operations of the tools: a subset of `node:fs/promises`, and `existsSync`, which
 * never throws, with `statSync` and `readFileSync` (the header of a clip, which a check reads
 * in one synchronous call). @beff/aula-video and the CLI take the same capability. */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat" | "realpath"
> & {
  existsSync: typeof existsSync;
  statSync: typeof statSync;
  readFileSync: typeof readFileSync;
};
export type FsCapability = Capability<"fs", FsLike>;

/** The part of `fetch` that the download uses. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

/** A wait, in milliseconds: the backoff between tries of a download. The entry point gives the
 * real one; a test gives a fake that records the waits and settles at once. */
export type Sleep = (ms: number) => Promise<void>;

/** One try of a download, after it ends: a try that failed, with whether another follows, or a
 * try that succeeded after a failure. A first try that succeeds is not reported: `downloading`
 * already said the download starts, and the happy path adds no line. */
export type DownloadTried =
  | { kind: "failed"; file: string; attempt: number; tries: number; reason: string; retrying: boolean }
  | { kind: "downloaded"; file: string; attempt: number; tries: number };

/** The number of tries of one download. */
export const DOWNLOAD_TRIES = 4;
/** The wait before the second try, in milliseconds. Each later wait is two times longer. */
export const DOWNLOAD_FIRST_WAIT = 500;

/** Why a download failed in transport: the code of its cause (`ECONNRESET`), or the message of
 * the cause, or the message of the error. A rejected `fetch` arrives as `fetch failed`, whose
 * cause alone says what failed; without the cause the reason would name nothing. */
function transportReason(error: unknown): string {
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  if (typeof cause === "string" && cause !== "") return cause;
  if (typeof cause === "object" && cause != null) {
    const code: unknown = Reflect.get(cause, "code");
    if (typeof code === "string" && code !== "") return code;
  }
  if (cause instanceof Error && cause.message !== "") return cause.message;
  if (error instanceof Error && error.message !== "") return error.message;
  return String(error);
}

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
  const made = await capabilities.fs.mkdtemp(path.join(folder, `.${path.basename(destination)}.`));
  // `await using` removes the temporary folder at the end, also after an error.
  await using work = {
    path: made,
    [Symbol.asyncDispose]: () => capabilities.fs.rm(made, { recursive: true, force: true }),
  };
  const staged = path.join(work.path, path.basename(destination));
  await capabilities.fs.writeFile(staged, bytes);
  await capabilities.fs.rename(staged, destination);
}

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use. A kept file
 * with another SHA-256 than `hash` is downloaded again. A download with an HTTP error, another
 * size or another SHA-256 is a Left: a voice file reports it as `voice-download`. `downloading`
 * gets the file name before a download.
 *
 * A try that fails in transport (a rejected `fetch` or `arrayBuffer()`), with an HTTP 5xx, short
 * or with another SHA-256 is tried again after a wait that doubles each time (#1428): a reset
 * connection, or a body cut short, is not the pinned file's fault, and the SHA-256 makes each
 * try safe. An HTTP status below 500 is not tried again. After the last try, the Left of that
 * try is the result, with its reason unchanged. `downloadTried` gets each failed try as it
 * fails, and a try that succeeds after a failure; a first try that succeeds gets nothing. */
async function download(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  destination: string,
  url: string,
  hash: string,
): Promise<Either<VoiceDownload, Uint8Array>> {
  if (capabilities.fs.existsSync(destination)) {
    // One synchronous read: a read in parts takes one turn of the event loop for each part, and
    // the main thread of `check` gives few turns while its order pass runs (#1167).
    const kept = new Uint8Array(capabilities.fs.readFileSync(destination));
    if (sha256(kept) === hash) return { _tag: "Right", right: kept };
  }
  const file = path.basename(destination);
  options.downloading(file);
  let failure: VoiceDownload = { url, status: null, reason: "the download failed" };
  for (let attempt = 1; attempt <= DOWNLOAD_TRIES; attempt++) {
    if (attempt > 1) await options.sleep(DOWNLOAD_FIRST_WAIT * 2 ** (attempt - 2));
    let bytes: Uint8Array | null | undefined = null;
    let retrying = true;
    try {
      const response = await options.fetch(url, { headers: { "User-Agent": "aula" } });
      if (!response.ok) {
        failure = { url, status: response.status, reason: `HTTP ${String(response.status)}` };
        retrying = response.status >= 500;
      } else {
        const body = new Uint8Array(await response.arrayBuffer());
        // A compressed body (GitHub Pages sends the weight file with gzip) has the length of the
        // compressed bytes: only a plain body is checked by its length. The SHA-256 checks each file.
        const plain = response.headers.get("Content-Encoding") == null;
        // Content-Length is optional in HTTP: a server may omit it, and a value that is not a
        // number names no length. Either way this length check is skipped; the pinned SHA-256
        // below still gates every accepted body, so skipping accepts nothing by itself. A length
        // of 0 (or a negative one) is kept as the number it parses to, as before.
        const lengthHeader = response.headers.get("Content-Length");
        const expected = lengthHeader == null ? null : Number(lengthHeader);
        if (plain && expected != null && !Number.isNaN(expected) && expected !== 0 && body.byteLength !== expected) {
          failure = { url, status: null, reason: "the download is not complete; run again to retry" };
        } else if (sha256(body) !== hash) {
          failure = { url, status: null, reason: "the download has the wrong SHA-256" };
        } else {
          bytes = body;
        }
      }
    } catch (error) {
      failure = { url, status: null, reason: transportReason(error) };
    }
    if (bytes != null) {
      await writeAtomic(capabilities, destination, bytes);
      if (attempt > 1) options.downloadTried({ kind: "downloaded", file, attempt, tries: DOWNLOAD_TRIES });
      return { _tag: "Right", right: bytes };
    }
    const again = retrying && attempt < DOWNLOAD_TRIES;
    options.downloadTried({
      kind: "failed",
      file,
      attempt,
      tries: DOWNLOAD_TRIES,
      reason: failure.reason,
      retrying: again,
    });
    if (!again) return { _tag: "Left", left: failure };
  }
  return { _tag: "Left", left: failure };
}

/** The bytes of `got`, or the error of its failed download. */
function bytesOf(got: Either<VoiceDownload, Uint8Array>): Uint8Array {
  if (got._tag === "Right") return got.right;
  const { url, reason } = got.left;
  return fault(`cannot download ${url}: ${reason}`, "run the command again; if it fails again, report it");
}

/** What aula-voice in Node needs besides the files. */
export interface AulaVoiceOptions {
  /** The download of the pinned files. */
  fetch: Fetch;
  /** The wait between tries of a download, in milliseconds. */
  sleep: Sleep;
  /** The asset cache (`assetCache`). */
  cache: string;
  /** Called with the name of a file before its download. */
  downloading: (file: string) => void;
  /** Called after a try of a download fails, and after a try that succeeds after a failure. */
  downloadTried: (tried: DownloadTried) => void;
}

/** The asset cache of aula, from the environment `env` and the home folder `home`: `AULA_CACHE`,
 * or `~/.cache/aula/assets`. */
export const assetCache = (env: Readonly<Record<string, string | undefined | null>>, home: string): string =>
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
): Promise<Either<VoiceDownload, Uint8Array>> {
  const destination = cachedAsset(options.cache, file);
  return download(capabilities, options, destination, assetUrl(host, file), file.sha256);
}

/** The token path with no model (`tokenBatches`): the token ids of each model run of a text, with
 * Kokoro v1.0's token table and misaki (in the engine). With the video lexicon `lexicon`
 * (`theme.narration.lexicon`), the phonemes are the ones that the narrator reads in that video:
 * `aula tokens <folder>` tests a reading with it (#1131). */
export function textTokens(lexicon: Lexicon, language: NarrationLanguage): (text: string) => Promise<TokenBatch[]> {
  const phonemize = languagePipe(language).phonemizer(new Set(KOKORO_VOCAB.keys()), lexicon);
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** The URL of a weight file in the release `models-avw-<sha256 prefix>` of aula-voice: the file the
 * Pages site (`AULA_VOICE_HOST*`) is built from. Node takes it from the release, not from Pages,
 * because Pages caches a variant of a weight file with an empty body for minutes at a time (seen
 * 2026-12-14 on the en, pt-BR and es-419 files; the test assets take it from the same release, in
 * `packages/dev-scripts/assets.ts`) and every retry then gets that same empty body. The pinned
 * SHA-256 gates the bytes either way. The browser player still loads the file from the Pages host. */
const voiceWeightsUrl = (file: AssetFile): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/models-avw-${file.sha256.slice(0, 8)}/${file.path}`;

/** The engine's weight file of aula-voice for `language` (`aulaVoiceOf`: its pin), from its release
 * through the asset cache. A Left is a file that could not be had. */
function aulaVoiceWeights(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  language: NarrationLanguage,
): Promise<Either<VoiceDownload, Uint8Array>> {
  const { file } = aulaVoiceOf(language);
  const destination = cachedAsset(options.cache, file);
  return download(capabilities, options, destination, voiceWeightsUrl(file), file.sha256);
}

/** The engine's weight file of aula-voice for `language` (`aulaVoiceWeights`): the CLI gets it
 * here. A file that cannot be had is an error. */
export async function aulaVoiceWeightFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  language: NarrationLanguage,
): Promise<Uint8Array> {
  return bytesOf(await aulaVoiceWeights(capabilities, options, language));
}

/** The bytes of the pinned file `file` of a voice, kept at `<cache>/<file.path>`. */
function voiceFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  file: PinnedFile,
): Promise<Either<VoiceDownload, Uint8Array>> {
  const destination = path.join(options.cache, file.path);
  return download(capabilities, options, destination, file.url, file.sha256);
}

/** The bytes of each of the pinned files `files` (`projectFiles`), in the asset cache: a missing
 * file is downloaded from its URL and checked by its SHA-256. A file that cannot be had is an
 * error. */
export async function pinnedFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly PinnedFile[],
): Promise<Uint8Array[]> {
  const bytes: Uint8Array[] = [];
  for (const file of files) bytes.push(bytesOf(await voiceFile(capabilities, options, file)));
  return bytes;
}

/** The files that a narrator of a voice needs (`NarratorParts`), from the asset cache. */
export function narratorParts(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): NarratorParts {
  return {
    aulaVoice: (language) => aulaVoiceWeightFile(capabilities, options, language),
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

/** The checks of the files of each voice in the asset cache (`Narrators.files`), remembered by
 * file, not by voice: aula-voice's weight file and the files that voices share are checked and
 * downloaded once. A call starts every check of its voice from the map, and gives the first
 * `Left` in file order. The map keeps only the outcome, with no bytes. */
export function voiceFileChecks(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
): (voice: Voice, language: NarrationLanguage) => Promise<Either<VoiceDownload, void>> {
  const checked = new Map<string, Promise<Either<VoiceDownload, void>>>();
  const check = (
    key: string,
    make: () => Promise<Either<VoiceDownload, Uint8Array>>,
  ): Promise<Either<VoiceDownload, void>> => {
    const kept =
      checked.get(key) ??
      make().then((got): Either<VoiceDownload, void> =>
        got._tag === "Right" ? { _tag: "Right", right: undefined } : got,
      );
    checked.set(key, kept);
    return kept;
  };
  return async (voice, language) => {
    const weights = aulaVoiceOf(language).file;
    const checks = [
      check(cachedAsset(options.cache, weights), () => aulaVoiceWeights(capabilities, options, language)),
      ...pinnedVoiceFiles(voice, language).map((file) =>
        check(path.join(options.cache, file.path), () => voiceFile(capabilities, options, file)),
      ),
    ];
    for (const got of await Promise.all(checks)) {
      if (got._tag === "Left") return got;
    }
    return { _tag: "Right", right: undefined };
  };
}

/** The files of `voice` in the asset cache (`Narrators.files`), checked on a new map: each call
 * checks anew, but a file shared inside the call is checked once. */
export function voiceFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  voice: Voice,
  language: NarrationLanguage,
): Promise<Either<VoiceDownload, void>> {
  return voiceFileChecks(capabilities, options)(voice, language);
}

/** The bytes of the stem files `files`, from `MUSIC_HOST` through the asset cache. */
export async function musicStemFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Uint8Array[]> {
  const got = await Promise.all(files.map((file) => hostedFile(capabilities, options, MUSIC_HOST, file)));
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

/** The narrators of each voice, with their files in the asset cache (`narratorParts`): one
 * narrator for each voice, made on first use. Each model loads on its first cue. The browser runs
 * the same code on the same files (`narrator`), so both give the same audio and word times. */
export function narrators(capabilities: Capabilities<FsCapability>, options: AulaVoiceOptions): Narrators {
  return {
    ...narratorsOf(narratorParts(capabilities, options)),
    files: voiceFileChecks(capabilities, options),
  };
}

/** aula-voice in Node speaking `language`: the narrator of `narrators(…).of("aula/aula", language)`. */
export function aulaVoice(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  language: NarrationLanguage,
): Narrator {
  return narrators(capabilities, options).of("aula/aula", language);
}

/** The module of the cue task (cue-task.ts) for aula's worker pool: the source in a checkout, the
 * compiled file next to the chunk of this module in the CLI's bundle. */
export const CUE_TASK = new URL(import.meta.url.endsWith(".ts") ? "cue-task.ts" : "cue-task.js", import.meta.url);

/** The result of timing a cue (`Narrator.tryTime` or `Narrator.predict`) with the key `key`: the
 * kept result, or the result of `make`. The CLI entry gives it as a capability. */
export type CueTimes = (
  key: string,
  make: () => Promise<Either<NoSpokenKind, Timing>>,
) => Promise<Either<NoSpokenKind, Timing>>;

/** No kept cue times: each cue is timed again. A source checkout of aula keeps nothing: its code
 * changes under the same install. */
export const timeEachCue: CueTimes = (_key, make) => make();

/** The cue times kept in `folder` (`node_modules/.cache/aula/cues` of the aula install) as JSON
 * files. The name of an entry is the SHA-256 of the aula `version` and the key: an update of aula
 * in the same `node_modules` times each cue again. A missing entry is timed and written atomically
 * (`writeAtomic`), so several aula processes at once are safe. An entry that does not parse is an
 * error with its path. Nothing deletes old entries. */
export function keptCueTimes(capabilities: Capabilities<FsCapability>, folder: string, version: string): CueTimes {
  const encoder = new TextEncoder();
  return async (key, make) => {
    const file = path.join(folder, `${sha256(encoder.encode(`${version}\n${key}`))}.json`);
    if (capabilities.fs.existsSync(file)) {
      const text = await capabilities.fs.readFile(file, "utf8");
      // An entry that does not parse fails with its path: `read <file> failed: <error>`. The
      // entry is from an earlier run of this version (the file name hashes the version), so it
      // is outside data: Beff validates it, and a shape it cannot read fails here rather than
      // becoming wrong timings. A JSON syntax error fails as before, with the same path.
      const kept: Either<NoSpokenKind, Timing> = await inStep(`read ${file}`, () => {
        const parsed = Parsers.KeptCueTiming.safeParse(JSON.parse(text) as unknown);
        if (!parsed.success) throw new Error(describeDecodeErrors(parsed.errors));
        return parsed.data;
      });
      return kept;
    }
    const made = await make();
    await writeAtomic(capabilities, file, encoder.encode(JSON.stringify(made)));
    return made;
  };
}

/** `given`, with the result of each `tryTime` and of each `predict` kept in `cueTimes`. The key is
 * the input of the cue: its voice, its words, and its text with its pauses (`TextCue`). The
 * predicted clock has no voice in its key: it is the same for each voice. A `tryTime` of a voice
 * that is not aula-voice also keeps its aula clock (the `reference` of its result, or its `Left`,
 * which is the reference's `Left`) under the aula-voice key of the cue, when it starts: the aula
 * clock of the same cue later in this call returns that entry and enqueues no cue (#1365). The map
 * is one per `keepingCueTimes` call (one per cue group), so a warm kept entry serves both sound
 * clocks from the Phonon entry, which stores the `reference` too. */
export function keepingCueTimes(given: Narrators, cueTimes: CueTimes): Narrators {
  const aulaClocks = new Map<string, Promise<Either<NoSpokenKind, Timing>>>();
  return {
    ...given,
    of: (voice, language) => {
      const narrator = given.of(voice, language);
      return {
        ...narrator,
        tryTime: (storage, words, text) => {
          const { plain, sentences, sentencePause } = text;
          const keyOf = (each: Voice): string =>
            JSON.stringify({ voice: each, language, words, plain, sentences: Array.from(sentences), sentencePause });
          const key = keyOf(voice);
          if (voice === "aula/aula") {
            const kept = aulaClocks.get(key);
            if (kept != null) return kept;
            return cueTimes(key, () => narrator.tryTime(storage, words, text));
          }
          const result = cueTimes(key, () => narrator.tryTime(storage, words, text));
          aulaClocks.set(
            keyOf("aula/aula"),
            result.then((timed) => {
              if (timed._tag === "Left") return timed;
              const reference = timed.right.reference;
              if (reference == null)
                fault("a timing of a voice that is not aula-voice has no aula-voice reference", "report it");
              return { _tag: "Right" as const, right: reference };
            }),
          );
          return result;
        },
        predict: (storage, words, text) => {
          const { plain, sentences, sentencePause } = text;
          const key = JSON.stringify({
            predicted: true,
            language,
            words,
            plain,
            sentences: Array.from(sentences),
            sentencePause,
          });
          return cueTimes(key, () => narrator.predict(storage, words, text));
        },
      };
    },
  };
}
