// aula-voice in Node, for the aula command, with the parts that need Node:
// - The asset cache: the first use of a pinned file downloads the tarball of its npm package
//   from the npm registry (never from the asset host of the pages), and puts each file of the
//   package in the cache (`<cache>/<sha256>/<file>`, the layout of the hosts and of the packages)
//   after a check of its SHA-256. A file gets its place only after that check, so a file at its
//   place is not hashed again. `hostedBytes` is the `assets.hosted` of each Node entry.
// - The token path of `aula tokens` (`tokenBatches` of the engine).
// - `requirePhonon`: the `phonon` of each Node entry, the one-thread build of the Phonon runtime.
// - The checks of the files of a voice (`checkVoiceFiles`): `aula` reports a file that cannot be had
//   as `voice-download`.
// - The cue task (cue-task.ts, `CUE_TASK`): one cue on a worker of aula's worker pool, with the
//   narrator of that worker.
// - The kept cue times (`getCueTimeMemoized`): the result of timing a cue, a file in
//   `<cache>/cues/`, kept between runs of one build of aula (`getCueBuildMemoized`).

import type { existsSync, readFileSync, statSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import type { Lexicon, NarrationLanguage } from "@beff/aula";
import {
  type CueKey,
  type Either,
  type EngineFs,
  fault,
  type RunStorageCapability,
  lexiconEntries,
  type TokenBatch,
  type HostedFile,
  type NpmFile,
  type PinnedFile,
  runEngine,
  textEngine,
  type AssetsCapability,
  once,
} from "aula-engine";
import { CORE, type HttpCapability, type LogCapability } from "aula-engine/capability";

import type { SpeechTiming } from "./aula-voice.ts";
import type { TextCue, VoiceDownload } from "./narrator.ts";
import type { PhononRuntime } from "./phonon.ts";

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
} & Partial<Omit<EngineFs, "readFileSync">>;
export type FsCapability = Capability<"fs", FsLike>;

/** What a download into the asset cache uses: the files, the network, the log, and the run
 * storage, which keeps the download of each npm package of the run. */
type DownloadCapabilities = Capabilities<FsCapability | HttpCapability | LogCapability | RunStorageCapability>;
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

/** The SHA-256 of `bytes`, in lowercase hexadecimal (Web Crypto). */
async function digestHex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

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

/** The body of `url`, with one log line that names `name` first.
 *
 * One try, with no retry and no fallback (#1530): a download that fails in transport, with an
 * HTTP error or short is a Left that names the URL and the reason. */
async function fetched(
  capabilities: Capabilities<HttpCapability | LogCapability>,
  name: string,
  url: string,
): Promise<Either<VoiceDownload, Uint8Array<ArrayBuffer>>> {
  capabilities.log.err(`Downloading ${name}`);
  let body: Uint8Array<ArrayBuffer>;
  let plain: boolean;
  let expected: number | null | undefined;
  try {
    // Identity, not gzip: the host serves an empty body to a gzip-accepting request for some
    // pinned files (the en and pt-BR weight files, seen 2026-12-14), and the SHA-256 gates the
    // exact bytes either way, so compression would buy nothing here.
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
    // names no length. Either way this length check is skipped; the pinned SHA-256 still gates
    // every accepted file.
    const lengthHeader = response.headers.get("Content-Length");
    expected = lengthHeader == null ? null : Number(lengthHeader);
  } catch (error) {
    return { _tag: "Left", left: { url, status: null, reason: transportReason(error) } };
  }
  if (plain && expected != null && !Number.isNaN(expected) && expected !== 0 && body.byteLength !== expected) {
    return { _tag: "Left", left: { url, status: null, reason: "the download is not complete" } };
  }
  return { _tag: "Right", right: body };
}

/** The bytes of the file at `destination`: a kept file, read with no check (it got its place only
 * after its SHA-256 was checked), or none. */
function keptBytes(capabilities: Capabilities<FsCapability>, destination: string): Uint8Array | null | undefined {
  // One synchronous read: a read in parts takes one turn of the event loop for each part, and
  // the main thread of `check` gives few turns while its order pass runs (#1167).
  return capabilities.fs.existsSync(destination) ? new Uint8Array(capabilities.fs.readFileSync(destination)) : null;
}

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use (`fetched`)
 * and kept only with the SHA-256 `hash`.
 *
 * Only a whole file with the pinned SHA-256 is kept, written to a temporary file in the same
 * folder and renamed into place (`writeAtomic`): several processes (the workers of the CLI's
 * pool, the test workers) can ask for the same file at once, and each sees a whole file or none. */
async function download(
  capabilities: Capabilities<FsCapability | HttpCapability | LogCapability>,
  destination: string,
  url: string,
  hash: string,
): Promise<Either<VoiceDownload, Uint8Array>> {
  const old = keptBytes(capabilities, destination);
  if (old != null) return { _tag: "Right", right: old };
  const got = await fetched(capabilities, path.basename(destination), url);
  if (got._tag === "Left") return got;
  if ((await digestHex(got.right)) !== hash)
    return { _tag: "Left", left: { url, status: null, reason: "the download has the wrong SHA-256" } };
  await writeAtomic(capabilities, destination, got.right);
  return got;
}

/** The bytes of the gzip file `zipped`, or why they do not unzip. */
async function gunzip(zipped: Uint8Array<ArrayBuffer>): Promise<Either<string, Uint8Array>> {
  try {
    const stream = new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"));
    return { _tag: "Right", right: new Uint8Array(await new Response(stream).arrayBuffer()) };
  } catch (error) {
    return { _tag: "Left", left: `the tarball does not unzip: ${transportReason(error)}` };
  }
}

/** Puts each hosted file of the npm package `npm` in the asset cache `cache`: one download of its
 * tarball from the registry in a run, kept in `runStorage`. Each file of the tarball at
 * `package/<sha256>/<name>` (`tar-header` of the engine) is checked by the SHA-256 of its folder,
 * and written to its place unless it is there. A Left names the tarball and the reason. */
function getPackageMemoized(
  capabilities: DownloadCapabilities,
  cache: string,
  npm: NpmFile,
): Promise<Either<VoiceDownload, void>> {
  return once(capabilities, `npmPackage:${npm.tarball}`, async (): Promise<Either<VoiceDownload, void>> => {
    const url = npm.tarball;
    const got = await fetched(capabilities, `${npm.name}@${npm.version}`, url);
    if (got._tag === "Left") return got;
    const unzipped = await gunzip(got.right);
    if (unzipped._tag === "Left") return { _tag: "Left", left: { url, status: null, reason: unzipped.left } };
    const tar = unzipped.right;
    const { site } = runEngine();
    for (let at = 0, entry = site.tarHeader(tar.subarray(at, at + 512)); entry != null;) {
      if (entry.file != null) {
        const bytes = tar.slice(at + 512, at + 512 + entry.size);
        if ((await digestHex(bytes)) !== entry.file.sha256)
          return { _tag: "Left", left: { url, status: null, reason: `${entry.file.path} has the wrong SHA-256` } };
        const destination = path.join(cache, entry.file.path);
        if (!capabilities.fs.existsSync(destination)) await writeAtomic(capabilities, destination, bytes);
      }
      at += entry.next;
      entry = site.tarHeader(tar.subarray(at, at + 512));
    }
    return { _tag: "Right", right: undefined };
  });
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
 * on its host and in its npm package (`hostedFiles` of the engine's `site`). */
export const cachedAsset = (cache: string, file: HostedFile): string => path.join(cache, file.path);

/** The bytes of `file`, kept in the asset cache `cache`: when it is missing there, its npm
 * package is downloaded from the registry (`getPackageMemoized`), never its URL. A file of no
 * package is an error. */
export async function hostedFile(
  capabilities: DownloadCapabilities,
  cache: string,
  file: HostedFile,
): Promise<Either<VoiceDownload, Uint8Array>> {
  const destination = cachedAsset(cache, file);
  const old = keptBytes(capabilities, destination);
  if (old != null) return { _tag: "Right", right: old };
  const npm = file.npm ?? fault(`${file.url} is in no npm package of aula`, "report it");
  const got = await getPackageMemoized(capabilities, cache, npm);
  if (got._tag === "Left") return got;
  const bytes = keptBytes(capabilities, destination);
  if (bytes == null)
    return { _tag: "Left", left: { url: npm.tarball, status: null, reason: `the package has no ${file.path}` } };
  return { _tag: "Right", right: bytes };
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

/** The bytes of each of `files` in the asset cache `cache`, downloaded from its `url` when it is
 * missing there and checked by its SHA-256: the files of a release that no npm package has (the
 * tests of aula-voice). A file that cannot be had is an error. */
export async function urlFiles(
  capabilities: Capabilities<FsCapability | HttpCapability | LogCapability>,
  cache: string,
  files: readonly HostedFile[],
): Promise<Uint8Array[]> {
  const bytes: Uint8Array[] = [];
  for (const file of files)
    bytes.push(bytesOf(await download(capabilities, cachedAsset(cache, file), file.url, file.sha256)));
  return bytes;
}

/** Each of the pinned files `files` at its place on its host (`hostedFiles` of the engine's
 * `site`). */
export async function placed(files: readonly PinnedFile[]): Promise<HostedFile[]> {
  return runEngine().site.hostedFiles([...files]);
}

/** The bytes of the pinned file `file` in the asset cache `cache`: a missing file comes from its
 * npm package (`hostedFile`). A file that cannot be had is a Left that names the URL and the
 * reason. Each Node entry gives it as `assets.hosted`. */
export async function hostedBytes(
  capabilities: DownloadCapabilities,
  cache: string,
  file: PinnedFile,
): Promise<Either<string, Uint8Array>> {
  const [hosted] = await placed([file]);
  const got = await hostedFile(capabilities, cache, hosted ?? fault(`no place of ${file.name}`));
  if (got._tag === "Right") return got;
  const { url, reason } = got.left;
  const name = url.split("/").at(-1) ?? url;
  return { _tag: "Left", left: `cannot download ${name} from ${url}: ${reason}` };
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

/** The pinned file `pinned` in the asset cache `cache`, kept in `runStorage`: a file at its place
 * is there with no read (it got its place only after its SHA-256 was checked), and a missing file
 * is downloaded. A Left is the file that could not be had. */
function getVoiceFileMemoized(
  capabilities: Capabilities<FsCapability | HttpCapability | LogCapability | RunStorageCapability>,
  cache: string,
  pinned: PinnedFile,
): Promise<Either<VoiceDownload, void>> {
  return once(capabilities, `voiceFile:${pinned.sha256}`, async (): Promise<Either<VoiceDownload, void>> => {
    const [file] = await placed([pinned]);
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
  capabilities: Capabilities<FsCapability | HttpCapability | LogCapability | RunStorageCapability>,
  cache: string,
  voice: string,
  language: NarrationLanguage,
): Promise<Either<VoiceDownload, void>> {
  const { site } = runEngine();
  const { defaultVoice } = site.catalog();
  const files = new Map(
    [...site.voiceFiles(defaultVoice, language).files, ...site.voiceFiles(voice, language).files].map((file) => [
      file.sha256,
      file,
    ]),
  );
  for (const got of await Promise.all(
    [...files.values()].map((file) => getVoiceFileMemoized(capabilities, cache, file)),
  )) {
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
    const { tts } = runEngine();
    const core = await Promise.all(Object.values(CORE).map((url) => capabilities.assets.packaged(url)));
    return tts.cueBuild(core);
  });
}

/** What the kept cue times use: aula's files (the build) and the values of the run. The file cache
 * of the cues is read and written by the engine, with the `fs` of the bag when it has one. */
type CueCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** The WIT key of the cue: the voice (none: the predicted clock), its words and text. */
function cueKeyOf(
  voice: string | null | undefined,
  language: NarrationLanguage,
  words: readonly string[],
  text: TextCue,
): CueKey {
  const { plain, sentences, sentencePause } = text;
  return {
    ...(voice == null ? {} : { voice }),
    language,
    words: [...words],
    plain: [...plain],
    sentences: Uint32Array.from(sentences),
    sentencePause,
  };
}

/** The `runStorage` key of the cue with the key `key`. */
const cueKey = (key: CueKey): string => `cue:${JSON.stringify({ ...key, sentences: Array.from(key.sentences) })}`;

/** The result of timing the cue with the key `key` (`Narrator.tryTime` or `Narrator.predict`),
 * kept in `runStorage` and in the folder `cues` (`<cache>/cues`): the engine reads the file of the
 * cue when it is there, else this calls `make`, and the engine writes the result to its file
 * atomically (`keep-cue`), so several aula processes at once are safe. The name of the file is the
 * SHA-256 of the build (`getCueBuildMemoized`) and the key. A file that does not parse is an error
 * with its path. Nothing deletes old files. */
function getCueTimeMemoized(
  capabilities: CueCapabilities,
  cues: string,
  key: CueKey,
  make: () => Promise<SpeechTiming>,
): Promise<SpeechTiming> {
  return once(capabilities, cueKey(key), async () => {
    const build = await getCueBuildMemoized(capabilities);
    const { tts } = runEngine();
    const kept = tts.keptCue(cues, build, key);
    if (kept != null) return kept;
    const made = await make();
    tts.keepCue(cues, build, key, made);
    return made;
  });
}

/** The `tryTime` of the cue `words` (`text`) of `voice` in `language`, kept in the folder `cues`
 * (`getCueTimeMemoized`): the kept result, or the result of `make`. The key is the input of the
 * cue: its voice, its words, and its text with its pauses (`TextCue`). A `tryTime` of a voice that
 * is not aula-voice also keeps its aula clock (the `reference` of its result, or its `no-speech`,
 * which is the reference's `no-speech`) in `runStorage` under the aula-voice key of the cue, when
 * it starts: the aula clock of the same cue later returns that value and enqueues no cue. A kept
 * file serves both sound clocks from the Phonon file, which stores the `reference` too. */
export async function keptTryTime(
  capabilities: CueCapabilities,
  cues: string,
  voice: string,
  language: NarrationLanguage,
  words: readonly string[],
  text: TextCue,
  make: () => Promise<SpeechTiming>,
): Promise<SpeechTiming> {
  const result = getCueTimeMemoized(capabilities, cues, cueKeyOf(voice, language, words, text), make);
  const { site } = runEngine();
  const { defaultVoice } = site.catalog();
  if (voice === defaultVoice) return result;
  const referenceKey = cueKeyOf(defaultVoice, language, words, text);
  void once(capabilities, cueKey(referenceKey), () =>
    result.then((timed) => {
      if (timed.tag === "no-speech") return timed;
      const reference = timed.val.reference;
      if (reference == null)
        fault("a timing of a voice that is not aula-voice has no aula-voice reference", "report it");
      return { tag: "timing" as const, val: reference };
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
  make: () => Promise<SpeechTiming>,
): Promise<SpeechTiming> {
  return getCueTimeMemoized(capabilities, cues, cueKeyOf(null, language, words, text), make);
}
