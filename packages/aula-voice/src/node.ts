// aula-voice in Node, for the aula command, with the parts that need Node:
// - The asset cache: the first use downloads each pinned file from its host into the cache
//   (`<cache>/<sha256>/<file>`, the layout of the hosts) and checks its SHA-256.
// - The token path of `aula tokens` (`tokenBatches` of the engine).
// - aula-voice on aula's engine, aula-voice-tts (`aula-voice-tts.ts`, the model of the browser too):
//   `speak` for `aula export`, and `time` for the commands that draw with no sound. Its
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
import type { Lexicon, NarrationLanguage, Voice } from "@beff/aula";
import {
  type Either,
  fault,
  inStep,
  isNarrationLanguage,
  type LaziesCapability,
  lexiconEntries,
  type TaggerFiles,
  type TaggerLanguage,
  type TokenBatch,
  type EngineCapability,
  type G2pCapability,
  type HostedFile,
  type PinnedFile,
  textEngine,
} from "aula-engine";

import { aulaVoiceOf, LANGUAGE_PIPES, type NoSpokenKind, type Timing } from "./aula-voice.ts";
import { type Narrator, narratorsOf, type NarratorParts, type Narrators, type VoiceDownload } from "./narrator.ts";
import { describeDecodeErrors, Parsers } from "./parsers.ts";
import { TAGGER_FILES } from "./tagger-files.ts";
import { VOICES, voiceFiles as pinnedVoiceFiles } from "./voices.ts";

export type { Narrator, Narrators } from "./narrator.ts";

/** The file operations of the tools: a subset of `node:fs/promises`, and `existsSync`, which
 * never throws, with `statSync` and `readFileSync` (the header of a clip, which a check reads
 * in one synchronous call). aula-video and the CLI take the same capability. */
type FsLike = Pick<
  typeof fsPromises,
  | "readFile"
  | "writeFile"
  | "rename"
  | "rm"
  | "mkdir"
  | "mkdtemp"
  | "readdir"
  | "stat"
  | "realpath"
  | "symlink"
  | "lstat"
> & {
  existsSync: typeof existsSync;
  statSync: typeof statSync;
  readFileSync: typeof readFileSync;
};
export type FsCapability = Capability<"fs", FsLike>;

/** The part of `fetch` that the download uses. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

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
export async function writeAtomic(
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
 * with another SHA-256 than `hash` is downloaded again. `downloading` gets the file name before a
 * download.
 *
 * One try, with no retry and no fallback (#1530): a download that fails in transport, with an
 * HTTP error, short or with another SHA-256 is a Left that names the URL and the reason. Only a
 * whole file with the pinned SHA-256 is kept, written to a temporary file in the same folder and
 * renamed into place (`writeAtomic`): several processes (the workers of the CLI's pool, the test
 * workers) can ask for the same file at once, and each sees a whole file or none. */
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
  options.downloading(path.basename(destination));
  let body: Uint8Array;
  let plain: boolean;
  let expected: number | null | undefined;
  try {
    // Identity, not gzip: the host serves an empty body to a gzip-accepting request for some
    // pinned files (the en and pt-BR weight files, seen 2026-12-14), and the SHA-256 below
    // gates the exact bytes either way, so compression would buy nothing here.
    // `Connection: close`: each download has a connection of its own. A kept-alive connection
    // that the host closed while the event loop was busy (a model run, the order pass of
    // `check`) is still in the pool, and a download that reuses it fails at once with
    // `UND_ERR_SOCKET` (#1530: the second release file after a model run, every time).
    const response = await options.fetch(url, {
      headers: { "User-Agent": "aula", "Accept-Encoding": "identity", Connection: "close" },
    });
    if (!response.ok)
      return { _tag: "Left", left: { url, status: response.status, reason: `HTTP ${String(response.status)}` } };
    body = new Uint8Array(await response.arrayBuffer());
    // A compressed body (a host may send the weight file with gzip) has the length of the
    // compressed bytes: only a plain body is checked by its length. The SHA-256 checks each file.
    plain = response.headers.get("Content-Encoding") == null;
    // Content-Length is optional in HTTP: a server may omit it, and a value that is not a number
    // names no length. Either way this length check is skipped; the pinned SHA-256 below still
    // gates every accepted body.
    const lengthHeader = response.headers.get("Content-Length");
    expected = lengthHeader == null ? null : Number(lengthHeader);
  } catch (error) {
    return { _tag: "Left", left: { url, status: null, reason: transportReason(error) } };
  }
  if (plain && expected != null && !Number.isNaN(expected) && expected !== 0 && body.byteLength !== expected) {
    return { _tag: "Left", left: { url, status: null, reason: "the download is not complete" } };
  }
  if (sha256(body) !== hash)
    return { _tag: "Left", left: { url, status: null, reason: "the download has the wrong SHA-256" } };
  await writeAtomic(capabilities, destination, body);
  return { _tag: "Right", right: body };
}

/** The bytes of `got`, or the error of its failed download. */
export function bytesOf(got: Either<VoiceDownload, Uint8Array>): Uint8Array {
  if (got._tag === "Right") return got.right;
  const { url, reason } = got.left;
  const file = url.split("/").at(-1) ?? url;
  return fault(`cannot download ${file} from ${url}: ${reason}`, "run the command again; if it fails again, report it");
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
export const assetCache = (env: Readonly<Record<string, string | undefined | null>>, home: string): string =>
  env["AULA_CACHE"] ?? path.join(home, ".cache/aula/assets");

/** The place of `file` in the asset cache `cache`: `<cache>/<sha256>/<file>`, the path of the file
 * on its host (`hostedFiles` of the engine's `site`). */
export const cachedAsset = (cache: string, file: HostedFile): string => path.join(cache, file.path);

/** The bytes of `file`, kept in the asset cache: downloaded from its URL only when it is missing
 * there, and checked by its SHA-256. */
export function hostedFile(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  file: HostedFile,
): Promise<Either<VoiceDownload, Uint8Array>> {
  return download(capabilities, options, cachedAsset(options.cache, file), file.url, file.sha256);
}

/** The bytes of each of the hosted files `files`, in the asset cache (`hostedFile`). A file that
 * cannot be had is an error. */
export async function hostedFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly HostedFile[],
): Promise<Uint8Array[]> {
  const bytes: Uint8Array[] = [];
  for (const file of files) bytes.push(bytesOf(await hostedFile(capabilities, options, file)));
  return bytes;
}

/** Each of the pinned files `files` at its place on its host (`hostedFiles` of the engine's
 * `site`). */
export async function placed(
  capabilities: Capabilities<EngineCapability>,
  files: readonly PinnedFile[],
): Promise<HostedFile[]> {
  const engine = await capabilities.getEngine();
  return engine.site.hostedFiles([...files]);
}

/** The bytes of each of the pinned files `files` (the hosted files of a site, `site-files` of the
 * engine), in the asset cache: a missing file is downloaded from its host and checked by its SHA-256. A file that cannot be had is an
 * error. */
export async function pinnedFiles(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  options: AulaVoiceOptions,
  files: readonly PinnedFile[],
): Promise<Uint8Array[]> {
  return hostedFiles(capabilities, options, await placed(capabilities, files));
}

/** The files of the tagger of `language` (`TAGGER_FILES`) from the asset host, through the asset
 * cache. A failed download is an error that names the URL and the reason. */
export async function taggerFiles(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  options: AulaVoiceOptions,
  language: TaggerLanguage,
): Promise<TaggerFiles> {
  const files = TAGGER_FILES[language];
  const [weights, labels] = await pinnedFiles(capabilities, options, [files.weights, files.labels]);
  return { weights: weights ?? fault(`no ${files.weights.name}`), labels: labels ?? fault(`no ${files.labels.name}`) };
}

/** The token path with no model (`tokenBatches` of the engine): the token ids of each model run of
 * a text in `language`, with Kokoro v1.0's token table and the G2P of the language. With the video
 * lexicon `lexicon` (`theme.narration.lexicon`), the phonemes are the ones that the narrator reads
 * in that video: `aula tokens --video <id>` tests a reading with it (#1131). Training data that
 * must match the narration at run time takes its tokens from here. */
export function textTokens(
  capabilities: Capabilities<EngineCapability | G2pCapability>,
  lexicon: Lexicon,
  language: NarrationLanguage,
): (text: string) => Promise<TokenBatch[]> {
  return async (text) => {
    const engine = await textEngine(capabilities, language);
    return engine.tts.tokenBatches(text, language, lexiconEntries(lexicon));
  };
}

/** The engine's weight file of aula-voice for `language` (`aulaVoiceOf`: its pin), from its host
 * through the asset cache: the CLI gets it here. A file that cannot be had is an error. */
export async function aulaVoiceWeightFile(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  options: AulaVoiceOptions,
  language: NarrationLanguage,
): Promise<Uint8Array> {
  const [bytes] = await pinnedFiles(capabilities, options, [aulaVoiceOf(language)]);
  return bytes ?? fault(`no aula-voice weight file of ${language}`);
}

/** The files that a narrator of a voice needs (`NarratorParts`), from the asset cache. */
export function narratorParts(
  capabilities: Capabilities<EngineCapability | FsCapability | G2pCapability>,
  options: AulaVoiceOptions,
): NarratorParts {
  return {
    getEngine: capabilities.getEngine,
    getG2p: capabilities.getG2p,
    aulaVoice: (language) => aulaVoiceWeightFile(capabilities, options, language),
    file: async (file) => {
      const [bytes] = await pinnedFiles(capabilities, options, [file]);
      return bytes ?? fault(`no ${file.name}`);
    },
    phonon: async () => {
      // The one-thread build with SIMD (no Relaxed SIMD: it can give other bits on another CPU).
      const runtime = await import("phonon-tts/raw");
      const wasm = createRequire(import.meta.url).resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm");
      await runtime.default({ module_or_path: await capabilities.fs.readFile(wasm) });
      return runtime;
    },
  };
}

/** Every pinned file of a voice, by its SHA-256: aula-voice's weight file of each language, and
 * the files of each voice. */
const PINNED_FILES = new Map(
  [
    ...Object.keys(LANGUAGE_PIPES)
      .filter(isNarrationLanguage)
      .flatMap((language) => pinnedVoiceFiles("aula/aula", language)),
    ...Object.values(VOICES).flatMap((entry) => entry.files),
  ].map((file) => [file.sha256, file]),
);

/** The checks of the files of each voice in the asset cache (`Narrators.files`), a lazy of
 * `capabilities.lazies` for each file, not for each voice: aula-voice's weight file and the files that voices
 * share are checked and downloaded once. A call starts every check of its voice, and gives the
 * first `Left` in file order. A check keeps only the outcome, with no bytes. */
export function voiceFileChecks(
  capabilities: Capabilities<EngineCapability | FsCapability | LaziesCapability>,
  options: AulaVoiceOptions,
): (voice: Voice, language: NarrationLanguage) => Promise<Either<VoiceDownload, void>> {
  const check = capabilities.lazies.keyed(async (key: string): Promise<Either<VoiceDownload, void>> => {
    const pinned = PINNED_FILES.get(key) ?? fault(`no pinned file ${key}`, "report it");
    const [file] = await placed(capabilities, [pinned]);
    const got = await hostedFile(capabilities, options, file ?? fault(`no place of ${pinned.name}`));
    return got._tag === "Right" ? { _tag: "Right", right: undefined } : got;
  });
  return async (voice, language) => {
    const files = new Set(
      [...pinnedVoiceFiles("aula/aula", language), ...pinnedVoiceFiles(voice, language)].map((file) => file.sha256),
    );
    for (const got of await Promise.all([...files].map(check))) {
      if (got._tag === "Left") return got;
    }
    return { _tag: "Right", right: undefined };
  };
}

/** The narrators of each voice, with their files in the asset cache (`narratorParts`): one
 * narrator for each voice, made on first use. Each model loads on its first cue, a lazy of
 * `capabilities.lazies`. The browser runs the same code on the same files (`narrator`), so both give the same
 * audio and word times. */
export function narrators(
  capabilities: Capabilities<EngineCapability | FsCapability | G2pCapability | LaziesCapability>,
  options: AulaVoiceOptions,
): Narrators {
  return {
    ...narratorsOf(capabilities, narratorParts(capabilities, options)),
    files: voiceFileChecks(capabilities, options),
  };
}

/** aula-voice in Node speaking `language`: the narrator of `narrators(…).of("aula/aula", language)`. */
export function aulaVoice(
  capabilities: Capabilities<EngineCapability | FsCapability | G2pCapability | LaziesCapability>,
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
        tryTime: (words, text) => {
          const { plain, sentences, sentencePause } = text;
          const keyOf = (each: Voice): string =>
            JSON.stringify({ voice: each, language, words, plain, sentences: Array.from(sentences), sentencePause });
          const key = keyOf(voice);
          if (voice === "aula/aula") {
            const kept = aulaClocks.get(key);
            if (kept != null) return kept;
            return cueTimes(key, () => narrator.tryTime(words, text));
          }
          const result = cueTimes(key, () => narrator.tryTime(words, text));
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
        predict: (words, text) => {
          const { plain, sentences, sentencePause } = text;
          const key = JSON.stringify({
            predicted: true,
            language,
            words,
            plain,
            sentences: Array.from(sentences),
            sentencePause,
          });
          return cueTimes(key, () => narrator.predict(words, text));
        },
      };
    },
  };
}
