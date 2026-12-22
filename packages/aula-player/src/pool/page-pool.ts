// The worker pool of the page (pool-browser.ts), made from the bag of the page on its first use and
// kept in its `runStorage`. Each worker of the app is on the pool: the build (src/build/build-task.ts:
// the bundles, the engine, the narration, off the page's thread) and the frames
// (src/render/render-task.ts) are tasks with an affinity, each on a worker of its own; each cue of
// the narration is a task (cue-task.ts of aula-voice) on the next free worker.
//
// A worker asks the page for a shared value on its first use: the page compiles the engine one
// time, and reads each G2P data file, the weight file and the files of a voice one time, when a
// worker first asks for it. A page that is cross-origin isolated shares the bytes with each worker
// (a SharedArrayBuffer); another page posts a copy to each worker that asks.
//
// The page downloads the files of a Phonon voice when a worker asks for them (its first cue),
// keeps them in Cache Storage, and shares them with the workers; the load of the voice shows its
// progress (`getVoiceLoadsMemoized`).

import type { Capabilities } from "@beff/diy";
import {
  catalogVoice,
  type Either,
  getEngineModulesMemoized,
  type NarrationCatalog,
  type PinnedFile,
  once,
  type RunStorageCapability,
} from "aula-engine";
import {
  type ClockCapability,
  CORE,
  type HttpCapability,
  type LogCapability,
  PACKAGED_FILES,
  SAMPLER,
} from "aula-engine/capability";
import { browserSize, phononWorkers, type Pool } from "aula-project";
import { CrashError } from "aula-ui/crash";
// The SIMD file of each build of Phonon (no Relaxed SIMD: it can give other bits on another CPU).
import phononOneThread from "phonon-tts/wasm/phonon_tts_simd_bg.wasm?url";
import phononThreads from "phonon-tts/wasm-threads/phonon_tts_simd_bg.wasm?url";

import type { FilesCapability, PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { hostedFile, share } from "../narrator/download.ts";
import type { NarratorWorkers } from "../narrator/port.ts";
import { voiceLoads, type VoiceLoad } from "../narrator/voice-load.ts";
import { compileWasm, PHONON_WASM } from "./phonon-wasm.ts";
import { browserPool } from "./pool-browser.ts";
import { HOST_DATA, hostedSha256, packagedName, type SharedFile, SITE_ROOT, wasmName } from "./voice-files.ts";

/** What the pool of the page is made from. */
export type PagePoolCapabilities = Capabilities<
  | ClockCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The workers of the pool, and the Phonon workers: the build has at most this many cues of a
 * voice in work (narrator/port.ts). */
export const narratorWorkers = (capabilities: Capabilities<ThreadCapability>): NarratorWorkers => ({
  aulaVoice: browserSize(capabilities.thread.cores, capabilities.thread.memory),
  phonon: phononWorkers(capabilities.thread.cores ?? 2),
});

/** The absolute URL of the hosted file `file`, from the hosted files of the site list. */
async function hostedUrl(capabilities: Capabilities<FilesCapability>, file: PinnedFile): Promise<string> {
  const now = capabilities.files.files();
  if (now == null) throw new Error(`the page has no site files: no URL of the hosted file ${file.name}`);
  return now.hostedUrl(file);
}

/** The engine's catalog, from the site list: the languages, the voices and their files. */
export async function pageCatalog(capabilities: Capabilities<FilesCapability>): Promise<NarrationCatalog> {
  const now = capabilities.files.files();
  if (now == null) throw new Error("the page has no site files: no catalog of the voices");
  return now.catalog();
}

/** Shows no load: the player gives where loads show. */
const showNothing = (): void => undefined;

/** The loads of the voices of the page (narrator/voice-load.ts), kept for the run. The player
 * shows them: `show` gives where. */
export function getVoiceLoadsMemoized(
  capabilities: Capabilities<RunStorageCapability>,
): ReturnType<typeof voiceLoads> & { show(report: (load: VoiceLoad | null | undefined) => void): void } {
  return once(capabilities, "voice-loads", () => {
    let report: (load: VoiceLoad | null | undefined) => void = showNothing;
    const loads = voiceLoads((load) => {
      report(load);
    });
    return {
      ...loads,
      show: (to: (load: VoiceLoad | null | undefined) => void) => {
        report = to;
      },
    };
  });
}

/** A file of a Phonon voice or of a tagger, at its URL in the site list, from Cache Storage or a
 * checked download: `progress` gets the bytes that arrived. */
async function hostedShare(
  capabilities: Capabilities<
    ClockCapability | FilesCapability | HttpCapability | PageAssetsCapability | PageCapability
  >,
  file: PinnedFile,
  progress: (received: number) => void,
): Promise<Either<string, ArrayBuffer | SharedArrayBuffer>> {
  return hostedFile(capabilities, file, await hostedUrl(capabilities, file), progress);
}

/** A file of a Phonon voice: its download shows in the load of its voice. */
export const voiceFile = (
  capabilities: Capabilities<
    ClockCapability | FilesCapability | HttpCapability | PageAssetsCapability | PageCapability | RunStorageCapability
  >,
  file: PinnedFile,
): Promise<Either<string, ArrayBuffer | SharedArrayBuffer>> =>
  hostedShare(capabilities, file, (received) => {
    getVoiceLoadsMemoized(capabilities).progress(file, received);
  });

/** The name of each worker of the pool (in the browser's tools). */
const POOL_WORKER = "aula-pool";

/** The worker pool of the page, made on its first use. A worker that stopped with an error stops
 * the app: the error goes to the page's handler. */
export function getPoolMemoized(capabilities: PagePoolCapabilities): Pool {
  return once(capabilities, "pool", () =>
    browserPool({
      worker: () => capabilities.thread.start(POOL_WORKER),
      script: new URL("pool-worker.js", capabilities.thread.folder).href,
      size: narratorWorkers(capabilities).aulaVoice,
      shared: {
        [SITE_ROOT]: async () => {
          const files = capabilities.files.files();
          if (files == null) throw new Error("the page has no site files: no site root for a worker");
          return files.root;
        },
        [HOST_DATA]: async () => {
          const files = capabilities.files.files();
          if (files == null) throw new Error("the page has no site files: no host data for a worker");
          return files.host();
        },
        // Each compiled core module of the engine (compiled one time) and the sampler module.
        ...Object.fromEntries(
          Object.values(CORE).map((url) => [
            wasmName(url),
            async () => (await getEngineModulesMemoized(capabilities))[url.href],
          ]),
        ),
        [wasmName(SAMPLER)]: () => capabilities.assets.wasm(SAMPLER),
        // G2P files and the core bytes for the cue hash, read on first use.
        ...Object.fromEntries(
          [...PACKAGED_FILES, ...Object.values(CORE)].map((url) => [
            packagedName(url),
            async () => share(capabilities, await capabilities.assets.packaged(url)),
          ]),
        ),
        // Each build of Phonon's runtime, compiled one time for all the Phonon workers.
        [PHONON_WASM.one]: () => compileWasm(phononOneThread, (url) => capabilities.http(url)),
        [PHONON_WASM.threads]: () => compileWasm(phononThreads, (url) => capabilities.http(url)),
      },
      // The hosted files whose pins are in the catalog: the weight file of each aula voice (the
      // page preloads the default voice of the language, the others download from the site list),
      // the files of each voice (with the progress of the load of its voice), the tagger files and
      // the stems of the music library. A stem that does not download is shared as its message,
      // and the build shows it as an error of the music.
      unlisted: (name) => {
        const sha256 = hostedSha256(name);
        if (sha256 == null) return undefined;
        return async () => {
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
          const tagger = catalog.taggers.flatMap((row) => row.files).find((one) => one.sha256 === sha256);
          if (tagger != null) {
            const got = await hostedShare(capabilities, tagger, () => undefined);
            if (got._tag === "Left") throw new Error(got.left);
            return got.right;
          }
          const stem = catalog.tracks
            .flatMap((track) => track.instruments.flatMap((instrument) => instrument.takes))
            .find((one) => one.sha256 === sha256);
          if (stem == null) throw new Error(`the catalog has no hosted file ${sha256}`);
          const got = await hostedShare(capabilities, stem, () => undefined);
          return (got._tag === "Right" ? got.right : { failed: got.left }) satisfies SharedFile;
        };
      },
      crashed: (crash) => {
        throw new CrashError(crash);
      },
      log: (line) => {
        capabilities.log.err(`aula: ${line}`);
      },
    }),
  );
}
