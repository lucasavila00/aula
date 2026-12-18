// aula-voice in Node, for the aula command, with the parts that need Node:
// - The asset cache: the first use downloads each pinned file from its host into the cache
//   (`<cache>/<sha256>/<file>`, the layout of the hosts) and checks its SHA-256. A file gets its
//   place only after that check, so a file at its place is not hashed again. `hostedBytes` is the
//   `assets.hosted` of each Node entry.
// - The token path of `aula tokens` (`tokenBatches` of the engine).
// - `requirePhonon`: the `phonon` of each Node entry, the one-thread build of the Phonon runtime.
// - The checks of the files of a voice (`checkVoiceFiles`): `aula` reports a file that cannot be had
//   as `voice-download`.
// - The cue task (cue-task.ts, `CUE_TASK`): one cue on a worker of aula's worker pool, with the
//   narrator of that worker.
// - The kept cue times (`getCueTimeMemoized`): the result of timing a cue, a file in
//   `<cache>/cues/`, kept between runs of one build of aula (`getCueBuildMemoized`).

import { createHash } from "node:crypto";
import type { existsSync, readFileSync, statSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import type { Lexicon, NarrationLanguage, Voice } from "@beff/aula";
import {
  type Either,
  fault,
  inStep,
  isNarrationLanguage,
  type RunStorageCapability,
  lexiconEntries,
  type TokenBatch,
  type HostedFile,
  type PinnedFile,
  textEngine,
  type AssetsCapability,
  getEngineMemoized,
  once,
} from "aula-engine";
import { CORE, type HttpCapability, type LogCapability } from "aula-engine/capability";

import { AULA_VOICE_WEIGHT_FILES, LANGUAGE_PIPES, type NoSpokenKind, type Timing } from "./aula-voice.ts";
import type { TextCue, VoiceDownload } from "./narrator.ts";
import { describeDecodeErrors, Parsers } from "./parsers.ts";
import type { PhononRuntime } from "./phonon.ts";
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

/** What a download into the asset cache uses: the files, the network and the log. */
type DownloadCapabilities = Capabilities<FsCapability | HttpCapability | LogCapability>;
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

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use. A kept file is
 * read with no check: it got its place only after its SHA-256 `hash` was checked. A download logs
 * one line with the file name first.
 *
 * One try, with no retry and no fallback (#1530): a download that fails in transport, with an
 * HTTP error, short or with another SHA-256 is a Left that names the URL and the reason. Only a
 * whole file with the pinned SHA-256 is kept, written to a temporary file in the same folder and
 * renamed into place (`writeAtomic`): several processes (the workers of the CLI's pool, the test
 * workers) can ask for the same file at once, and each sees a whole file or none. */
async function download(
  capabilities: DownloadCapabilities,
  destination: string,
  url: string,
  hash: string,
): Promise<Either<VoiceDownload, Uint8Array>> {
  if (capabilities.fs.existsSync(destination)) {
    // One synchronous read: a read in parts takes one turn of the event loop for each part, and
    // the main thread of `check` gives few turns while its order pass runs (#1167).
    return { _tag: "Right", right: new Uint8Array(capabilities.fs.readFileSync(destination)) };
  }
  capabilities.log.err(`Downloading ${path.basename(destination)}`);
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
    const response = await capabilities.http(url, {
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

/** The asset cache of aula, from the environment `env` and the home folder `home`: `AULA_CACHE`,
 * or `~/.cache/aula/assets`. */
export const assetCache = (env: Readonly<Record<string, string | undefined | null>>, home: string): string =>
  env["AULA_CACHE"] ?? path.join(home, ".cache/aula/assets");

/** The place of `file` in the asset cache `cache`: `<cache>/<sha256>/<file>`, the path of the file
 * on its host (`hostedFiles` of the engine's `site`). */
export const cachedAsset = (cache: string, file: HostedFile): string => path.join(cache, file.path);

/** The bytes of `file`, kept in the asset cache `cache`: downloaded from its URL only when it is
 * missing there, and checked by its SHA-256. */
export function hostedFile(
  capabilities: DownloadCapabilities,
  cache: string,
  file: HostedFile,
): Promise<Either<VoiceDownload, Uint8Array>> {
  return download(capabilities, cachedAsset(cache, file), file.url, file.sha256);
}

/** The bytes of each of the hosted files `files`, in the asset cache `cache` (`hostedFile`). A
 * file that cannot be had is an error. */
export async function hostedFiles(
  capabilities: DownloadCapabilities,
  cache: string,
  files: readonly HostedFile[],
): Promise<Uint8Array[]> {
  const bytes: Uint8Array[] = [];
  for (const file of files) bytes.push(bytesOf(await hostedFile(capabilities, cache, file)));
  return bytes;
}

/** Each of the pinned files `files` at its place on its host (`hostedFiles` of the engine's
 * `site`). */
export async function placed(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  files: readonly PinnedFile[],
): Promise<HostedFile[]> {
  const client = await getEngineMemoized(capabilities);
  return client.site.hostedFiles([...files]);
}

/** The bytes of the pinned file `file` in the asset cache `cache`: a missing file is downloaded
 * from its host and checked by its SHA-256. A file that cannot be had is an error that names the
 * URL and the reason. Each Node entry gives it as `assets.hosted`. */
export async function hostedBytes(
  capabilities: Capabilities<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>,
  cache: string,
  file: PinnedFile,
): Promise<Uint8Array> {
  const [hosted] = await placed(capabilities, [file]);
  return bytesOf(await hostedFile(capabilities, cache, hosted ?? fault(`no place of ${file.name}`)));
}

/** The token path with no model (`tokenBatches` of the engine): the token ids of each model run of
 * a text in `language`, with Kokoro v1.0's token table and the G2P of the language. With the video
 * lexicon `lexicon` (`theme.narration.lexicon`), the phonemes are the ones that the narrator reads
 * in that video: `aula tokens --video <id>` tests a reading with it (#1131). Training data that
 * must match the narration at run time takes its tokens from here. */
export function textTokens(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  lexicon: Lexicon,
  language: NarrationLanguage,
): (text: string) => Promise<TokenBatch[]> {
  return async (text) => {
    const client = await textEngine(capabilities, language);
    return client.tts.tokenBatches(text, language, lexiconEntries(lexicon));
  };
}

/** The runtime of the Phonon voices in Node: the one-thread build with SIMD (no Relaxed SIMD: it
 * can give other bits on another CPU). Each Node entry gives it as `phonon`. */
export async function requirePhonon(): Promise<PhononRuntime> {
  const runtime = await import("phonon-tts/raw");
  const wasm = createRequire(import.meta.url).resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm");
  await runtime.default({ module_or_path: await readFile(wasm) });
  return runtime;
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

/** The pinned file with the SHA-256 `key` in the asset cache `cache`, kept in `runStorage`: a file
 * at its place is there with no read (it got its place only after its SHA-256 was checked), and a
 * missing file is downloaded. A Left is the file that could not be had. */
function getVoiceFileMemoized(
  capabilities: Capabilities<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>,
  cache: string,
  key: string,
): Promise<Either<VoiceDownload, void>> {
  return once(capabilities, `voiceFile:${key}`, async (): Promise<Either<VoiceDownload, void>> => {
    const pinned = PINNED_FILES.get(key) ?? fault(`no pinned file ${key}`, "report it");
    const [file] = await placed(capabilities, [pinned]);
    const hosted = file ?? fault(`no place of ${pinned.name}`);
    if (capabilities.fs.existsSync(cachedAsset(cache, hosted))) return { _tag: "Right", right: undefined };
    const got = await hostedFile(capabilities, cache, hosted);
    return got._tag === "Right" ? { _tag: "Right", right: undefined } : got;
  });
}

/** The check of the files of `voice` speaking `language` and of aula-voice in the asset cache
 * `cache` (`Narrators.files`): each file one time in the run (`getVoiceFileMemoized`), so
 * aula-voice's weight file and the files that voices share are checked and downloaded once. A call
 * starts every check of its voice, and gives the first `Left` in file order. */
export async function checkVoiceFiles(
  capabilities: Capabilities<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>,
  cache: string,
  voice: Voice,
  language: NarrationLanguage,
): Promise<Either<VoiceDownload, void>> {
  const files = new Set(
    [...pinnedVoiceFiles("aula/aula", language), ...pinnedVoiceFiles(voice, language)].map((file) => file.sha256),
  );
  for (const got of await Promise.all([...files].map((key) => getVoiceFileMemoized(capabilities, cache, key)))) {
    if (got._tag === "Left") return got;
  }
  return { _tag: "Right", right: undefined };
}

/** The module of the cue task (cue-task.ts) for aula's worker pool: the source in a checkout, the
 * compiled file next to the chunk of this module in the CLI's bundle. */
export const CUE_TASK = new URL(import.meta.url.endsWith(".ts") ? "cue-task.ts" : "cue-task.js", import.meta.url);

/** The build of aula that times the cues, kept in `runStorage`: the SHA-256 of the core modules of
 * the engine (aula-voice runs in it) and of the pinned weight files of aula-voice. An update of aula,
 * or a new build of the engine in a checkout, times each cue again. */
export function getCueBuildMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<string> {
  return once(capabilities, "cueBuild", async () => {
    const hash = createHash("sha256");
    for (const bytes of await Promise.all(Object.values(CORE).map((url) => capabilities.assets.packaged(url)))) {
      hash.update(bytes);
    }
    for (const file of AULA_VOICE_WEIGHT_FILES) hash.update(file.sha256);
    return hash.digest("hex");
  });
}

/** What the kept cue times use: aula's files (the build), the files, and the values of the run. */
type CueCapabilities = Capabilities<AssetsCapability | FsCapability | RunStorageCapability>;

/** The `runStorage` key of the cue with the key `key`. */
const cueKey = (key: string): string => `cue:${key}`;

/** The result of timing the cue with the key `key` (`Narrator.tryTime` or `Narrator.predict`),
 * kept in `runStorage` and in the folder `cues` (`<cache>/cues`): the file of the cue when it is
 * there, else the result of `make`, written to its file atomically (`writeAtomic`), so several aula
 * processes at once are safe. The name of the file is the SHA-256 of the build
 * (`getCueBuildMemoized`) and the key. A file that does not parse is an error with its path.
 * Nothing deletes old files. */
function getCueTimeMemoized(
  capabilities: CueCapabilities,
  cues: string,
  key: string,
  make: () => Promise<Either<NoSpokenKind, Timing>>,
): Promise<Either<NoSpokenKind, Timing>> {
  return once(capabilities, cueKey(key), async () => {
    const build = await getCueBuildMemoized(capabilities);
    const encoder = new TextEncoder();
    const file = path.join(cues, `${sha256(encoder.encode(`${build}\n${key}`))}.json`);
    if (capabilities.fs.existsSync(file)) {
      const text = await capabilities.fs.readFile(file, "utf8");
      // A file that does not parse fails with its path: `read <file> failed: <error>`. The file
      // is from an earlier run, so it is outside data: Beff validates it, and a shape it cannot
      // read fails here rather than becoming wrong timings.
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
  });
}

/** The `tryTime` of the cue `words` (`text`) of `voice` in `language`, kept in the folder `cues`
 * (`getCueTimeMemoized`): the kept result, or the result of `make`. The key is the input of the
 * cue: its voice, its words, and its text with its pauses (`TextCue`). A `tryTime` of a voice that
 * is not aula-voice also keeps its aula clock (the `reference` of its result, or its `Left`, which
 * is the reference's `Left`) in `runStorage` under the aula-voice key of the cue, when it starts:
 * the aula clock of the same cue later returns that value and enqueues no cue. A kept file serves
 * both sound clocks from the Phonon file, which stores the `reference` too. */
export function keptTryTime(
  capabilities: CueCapabilities,
  cues: string,
  voice: Voice,
  language: NarrationLanguage,
  words: readonly string[],
  text: TextCue,
  make: () => Promise<Either<NoSpokenKind, Timing>>,
): Promise<Either<NoSpokenKind, Timing>> {
  const { plain, sentences, sentencePause } = text;
  const keyOf = (each: Voice): string =>
    JSON.stringify({ voice: each, language, words, plain, sentences: Array.from(sentences), sentencePause });
  const result = getCueTimeMemoized(capabilities, cues, keyOf(voice), make);
  if (voice === "aula/aula") return result;
  void once(capabilities, cueKey(keyOf("aula/aula")), () =>
    result.then((timed) => {
      if (timed._tag === "Left") return timed;
      const reference = timed.right.reference;
      if (reference == null)
        fault("a timing of a voice that is not aula-voice has no aula-voice reference", "report it");
      return { _tag: "Right" as const, right: reference };
    }),
  );
  return result;
}

/** The `predict` of the cue `words` (`text`) in `language`, kept in the folder `cues`
 * (`getCueTimeMemoized`): the kept result, or the result of `make`. The predicted clock has no
 * voice in its key: it is the same for each voice. */
export function keptPredict(
  capabilities: CueCapabilities,
  cues: string,
  language: NarrationLanguage,
  words: readonly string[],
  text: TextCue,
  make: () => Promise<Either<NoSpokenKind, Timing>>,
): Promise<Either<NoSpokenKind, Timing>> {
  const { plain, sentences, sentencePause } = text;
  const key = JSON.stringify({
    predicted: true,
    language,
    words,
    plain,
    sentences: Array.from(sentences),
    sentencePause,
  });
  return getCueTimeMemoized(capabilities, cues, key, make);
}
