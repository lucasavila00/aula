// The part of the page that only a dynamic page has: the engine, the voices that the browser speaks, the runtime of
// Phonon and the hosted files (the weight file of the default voice, the voices, the G2P models and the stems of the music). Only `liveVoices` (live.ts) loads this
// module (`files.voices` of the bag): a prebuilt page has no copy of it.
//
// Each sentence is a task on the worker pool (src/pool/page-pool.ts). The voices (#934): the first sentence
// of a Phonon voice runs on a worker of its own with Phonon's thread build (`speech-threads`), so it plays
// sooner; the other sentences run on the pool with the one-thread build. A page that is not cross-origin
// isolated after its one isolation reload shows the error screen and plays nothing (#1315); there is no
// fallback voice.
//
// The page downloads the files of a Phonon voice when a worker asks for them (its first sentence),
// keeps them in Cache Storage, and shares them with the workers; the load of the voice shows its
// progress (`getVoiceLoadsMemoized`).

import type { Capabilities } from "@beff/diy";
import {
  catalogVoice,
  type Either,
  fault,
  getEngineModulesMemoized,
  type NarrationCatalog,
  once,
  type PinnedFile,
  type RunStorageCapability,
  type Voice,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { CORE } from "aula-engine/core-files";
import type { LiveVoices } from "aula-engine/site";
import type { RunOptions } from "aula-project";
import { FileError } from "aula-ui/crash";
// The SIMD file of each build of Phonon (no Relaxed SIMD: it can give other bits on another CPU).
import phononOneThread from "phonon-tts/wasm/phonon_tts_simd_bg.wasm?url";
import phononThreads from "phonon-tts/wasm-threads/phonon_tts_simd_bg.wasm?url";

import { keepAsset } from "../asset-cache.ts";
import type {
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  ThreadCapability,
} from "../capabilities.ts";
import { getPoolMemoized, getVoiceLoadsMemoized, narratorWorkers } from "../pool/page-pool.ts";
import { compileWasm } from "../pool/phonon-wasm.ts";
import { browserTask } from "../pool/tasks.ts";
import { type SharedFile, wasmName } from "../pool/voice-files.ts";
import { type Card, getCardMemoized } from "../splash/card.ts";
import { hostedFile, namedByUrl, readWithProgress, share } from "./download.ts";
import type { PageVoice } from "./serve.ts";

const SPEAK = browserTask("speech", "speak");
const SPEAK_THREADS = browserTask("speech-threads", "speak");

/** The workers of the Phonon voices: each one has a copy of the model, so they are few (the memory
 * of a page is not unbounded, and Firefox does not tell it), at most 2 (`phononWorkers`, #1517).
 * The first one runs the thread build. */
const PHONON_WORKERS = ["phonon-threads", "phonon-1"] as const;

/** What the read of a hosted file uses. */
type HostedCapabilities = Capabilities<
  ClockCapability | FilesCapability | HttpCapability | PageAssetsCapability | PageCapability | RunStorageCapability
>;

/** What a sentence on the pool uses. */
type VoiceCapabilities = Capabilities<
  | ClockCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The engine's catalog, from the site list: the languages, the voices and their files. */
async function pageCatalog(capabilities: Capabilities<FilesCapability>): Promise<NarrationCatalog> {
  const now = capabilities.files.files();
  if (now == null) throw new Error("the page has no site files: no catalog of the voices");
  return now.catalog();
}

/** A hosted file at its URL in the site list, from Cache Storage or a checked download: `progress` gets
 * the bytes that arrived. */
async function hostedShare(
  capabilities: Capabilities<
    ClockCapability | FilesCapability | HttpCapability | PageAssetsCapability | PageCapability
  >,
  file: PinnedFile,
  progress: (received: number) => void,
): Promise<Either<string, ArrayBuffer | SharedArrayBuffer>> {
  const now = capabilities.files.files();
  if (now == null) throw new Error(`the page has no site files: no URL of the hosted file ${file.name}`);
  return hostedFile(capabilities, file, await now.hostedUrl(file), progress);
}

/** A file of a Phonon voice: its download shows in the load of its voice. */
const voiceFile = (
  capabilities: HostedCapabilities,
  file: PinnedFile,
): Promise<Either<string, ArrayBuffer | SharedArrayBuffer>> =>
  hostedShare(capabilities, file, (received) => {
    getVoiceLoadsMemoized(capabilities).progress(file, received);
  });

/** Compiles the engine: the first worker that asks for it waits less. The page never runs it. */
export const startEngine = (
  capabilities: Capabilities<DocumentCapability | PageAssetsCapability | RunStorageCapability>,
): void => {
  // The loading card says that the script of the page runs.
  getCardMemoized(capabilities);
  void getEngineModulesMemoized(capabilities);
};

/** The compiled core module of the engine with the shared name `name` (`wasmName`). */
export async function engineModule(
  capabilities: Capabilities<PageAssetsCapability | RunStorageCapability>,
  name: string,
): Promise<unknown> {
  const url =
    Object.entries(CORE).find(([file]) => wasmName(file) === name)?.[1] ?? fault(`the pool shares no value ${name}`);
  return (await getEngineModulesMemoized(capabilities))[url.href];
}

/** The compiled module of a build of Phonon's runtime. */
export const phononModule = (
  capabilities: Capabilities<HttpCapability>,
  build: "one" | "threads",
): Promise<WebAssembly.Module> =>
  compileWasm(build === "one" ? phononOneThread : phononThreads, (url) => capabilities.http(url));

/** The hosted file with the SHA-256 `sha256` for the workers. Its pin is in the catalog: the weight file of
 * each aula voice (the page preloads the default voice of the language, the others download from the site
 * list), the files of each voice (with the progress of the load of its voice), the files of the text models
 * and the stems of the music library. A stem that does not download is shared as its message, and the build
 * shows it as an error of the music. */
export async function sharedHostedFile(capabilities: HostedCapabilities, sha256: string): Promise<SharedFile> {
  const catalog = await pageCatalog(capabilities);
  const file = catalog.voices.flatMap((voice) => voice.files).find((one) => one.sha256 === sha256);
  if (file != null) {
    // The default voice of each language has its file in the page's preload when it is the
    // language of the repository: the page reads it from the early request.
    const defaultFiles = catalog.languages.flatMap((row) => catalogVoice(catalog, row.defaultVoice).files);
    if (defaultFiles.some((one) => one.sha256 === sha256)) {
      const got = await capabilities.assets.hosted(file);
      if (got._tag === "Right") return share(capabilities, got.right);
    }
    const got = await voiceFile(capabilities, file);
    if (got._tag === "Left") throw new Error(got.left);
    return got.right;
  }
  const textModel = catalog.textModels.flatMap((row) => row.files).find((one) => one.sha256 === sha256);
  if (textModel != null) {
    const got = await hostedShare(capabilities, textModel, () => undefined);
    if (got._tag === "Left") throw new Error(got.left);
    return got.right;
  }
  const stem = catalog.tracks
    .flatMap((track) => track.instruments.flatMap((instrument) => instrument.takes))
    .find((one) => one.sha256 === sha256);
  if (stem == null) throw new Error(`the catalog has no hosted file ${sha256}`);
  const got = await hostedShare(capabilities, stem, () => undefined);
  return got._tag === "Right" ? got.right : { failed: got.left };
}

/** The sentences of the Phonon voices that wait or run on each of their workers. */
const getPhononJobsMemoized = (capabilities: Capabilities<RunStorageCapability | ThreadCapability>): number[] =>
  once(capabilities, "phonon-jobs", () => PHONON_WORKERS.slice(0, narratorWorkers(capabilities).phonon).map(() => 0));

/** Runs `task` of the voice `spoken`: a Phonon sentence runs on the Phonon worker with the fewest
 * sentences. The first one has the thread build, so a first sentence plays sooner. */
async function run<R>(
  capabilities: Capabilities<RunStorageCapability | ThreadCapability>,
  spoken: Voice,
  task: (options: RunOptions, threads: boolean) => Promise<R>,
  signal: AbortSignal,
): Promise<R> {
  if (spoken.family !== "phonon") return task({ signal }, false);
  const jobs = getPhononJobsMemoized(capabilities);
  const fewest = Math.min(...jobs);
  const index = jobs.indexOf(fewest);
  jobs[index] = fewest + 1;
  try {
    return await task({ signal, affinity: PHONON_WORKERS[index] ?? "phonon-threads" }, index === 0);
  } finally {
    jobs[index] = (jobs[index] ?? 1) - 1;
  }
}

/** The speech of a sentence (`PageVoice.speak`), from a task on the pool. Each sentence tells the load of
 * its voice (`getVoiceLoadsMemoized`). */
export async function speak(
  capabilities: VoiceCapabilities,
  ...[sentence, language, id, signal]: Parameters<PageVoice["speak"]>
): ReturnType<PageVoice["speak"]> {
  const spoken = catalogVoice(await pageCatalog(capabilities), id);
  const loads = getVoiceLoadsMemoized(capabilities);
  loads.asked(spoken);
  try {
    const speech = await run(
      capabilities,
      spoken,
      (options, threads) =>
        getPoolMemoized(capabilities).run(threads ? SPEAK_THREADS : SPEAK, { sentence, voice: id, language }, options),
      signal,
    );
    loads.answered(spoken);
    return speech;
  } finally {
    // A sentence that the build dropped (another voice) or that failed: its load no longer shows.
    loads.ended(spoken);
  }
}

/** Downloads and checks the files of the voice `id` (a pick in the cog menu). The load of the voice
 * shows from now: the download, then the start of the voice, until its first answer. A Left is what
 * failed: the file and the cause. */
export async function prepareVoice(
  capabilities: HostedCapabilities,
  id: string,
  signal: AbortSignal,
): Promise<Either<string, void>> {
  const stop = new Promise<Either<string, void>>((resolve) => {
    signal.addEventListener("abort", () => {
      resolve({ _tag: "Left", left: "cancelled" });
    });
  });
  const voice = catalogVoice(await pageCatalog(capabilities), id);
  getVoiceLoadsMemoized(capabilities).pick(voice);
  const files = Promise.all(voice.files.map((file) => voiceFile(capabilities, file))).then((got) => {
    for (const each of got) if (each._tag === "Left") return each;
    return { _tag: "Right" as const, right: undefined };
  });
  return await Promise.race([files, stop]);
}

/** Gives the loading card of the page to `tell` (`tellCard` of live.ts calls it). */
export function tellCard(
  capabilities: Capabilities<DocumentCapability | RunStorageCapability>,
  tell: (card: Card) => void,
): void {
  tell(getCardMemoized(capabilities));
}

/** The weight file `file` of the narrator's voice (`LiveVoices.weights`: its URL, its length and
 * its SHA-256). On a page that plays a video, its request (`request`: the inline script in the
 * page's head, `voiceScript` of `early.ts`) starts at the first byte of the HTML, in parallel
 * with the engine; on another page, at the first call. This checks the SHA-256 of the bytes and
 * keeps them in the page's Cache Storage (src/asset-cache.ts). The loading card shows the download. One
 * try, with no retry: a failure is the error screen, with the URL of the file. */
export async function readWeights(
  capabilities: Capabilities<ClockCapability | DocumentCapability | PageAssetsCapability | RunStorageCapability>,
  file: LiveVoices["weights"],
  request: (() => Promise<Response>) | null | undefined,
): Promise<Uint8Array<ArrayBuffer>> {
  const start = request ?? fault("the page has no request for the weight file of the narrator", "report it");
  const { url } = file;
  const card = getCardMemoized(capabilities);
  card.voice("download", 0, null);
  const response = await namedByUrl(url, start());
  if (!response.ok) throw new FileError(url, new Error(`HTTP ${String(response.status)}`));
  const bytes = await namedByUrl(
    url,
    readWithProgress(
      response,
      file.bytes,
      (received, total) => {
        card.voice("download", received, total);
      },
      () => capabilities.clock.now(),
      100,
    ),
  );
  const checked = await keepAsset(capabilities.assets.cache, url, bytes, file.sha256);
  if (checked._tag === "Left") throw new Error(checked.left);
  card.voice("downloaded", bytes.length, bytes.length);
  return bytes;
}
