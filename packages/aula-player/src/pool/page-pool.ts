// The worker pool of the page (pool-browser.ts), made from the bag of the page on its first use and
// kept in its `runStorage`. Each worker of the app is on the pool: the build (src/build/build-task.ts:
// the bundles, the engine, the narration, off the page's thread) and the frames
// (src/render/render-task.ts) are tasks with an affinity, each on a worker of its own; each sentence
// that a voice speaks in the browser is a task (sentence-task.ts of aula-voice) on the next free worker.
//
// A worker asks the page for a shared value on its first use: the page compiles the engine one
// time, and reads each G2P data file, the weight file and the files of a voice one time, when a
// worker first asks for it. A page that is cross-origin isolated shares the bytes with each worker
// (a SharedArrayBuffer); another page posts a copy to each worker that asks. The values of the voices
// come from the code that only a page whose browser speaks loads (`liveVoices`).

import type { Capabilities } from "@beff/diy";
import { getEngineModulesMemoized, once, type RunStorageCapability } from "aula-engine";
import { type ClockCapability, CORE, type HttpCapability, type LogCapability, SAMPLER } from "aula-engine/capability";
import { browserSize, phononWorkers, type Pool } from "aula-project";
import { CrashError } from "aula-ui/crash";

import type { FilesCapability, PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { liveVoices } from "../narrator/live.ts";
import type { NarratorWorkers } from "../narrator/port.ts";
import { voiceLoads, type VoiceLoad } from "../narrator/voice-load.ts";
import { PHONON_WASM } from "./phonon-wasm.ts";
import { browserPool } from "./pool-browser.ts";
import { hostedSha256, SITE_ROOT, wasmName } from "./voice-files.ts";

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

/** The workers of the pool, and the Phonon workers: the build has at most this many sentences
 * of a voice in work (narrator/port.ts). */
export const narratorWorkers = (capabilities: Capabilities<ThreadCapability>): NarratorWorkers => ({
  aulaVoice: browserSize(capabilities.thread.cores, capabilities.thread.memory),
  phonon: phononWorkers(capabilities.thread.cores ?? 2),
});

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

/** The name of each worker of the pool (in the browser's tools). */
const POOL_WORKER = "aula-pool";

/** The worker pool of the page, made on its first use. A worker that stopped with an error stops
 * the app: the error goes to the page's handler. */
export function getPoolMemoized(capabilities: PagePoolCapabilities): Pool {
  return once(capabilities, "pool", () =>
    browserPool({
      worker: () => capabilities.thread.start(POOL_WORKER),
      script: capabilities.thread.script,
      size: narratorWorkers(capabilities).aulaVoice,
      shared: {
        [SITE_ROOT]: async () => {
          const files = capabilities.files.files();
          if (files == null) throw new Error("the page has no site files: no site root for a worker");
          return files.root;
        },
        // Each compiled core module of the engine (compiled one time) and the sampler module.
        ...Object.fromEntries(
          Object.values(CORE).map((url) => [
            wasmName(url),
            async () => (await getEngineModulesMemoized(capabilities))[url.href],
          ]),
        ),
        [wasmName(SAMPLER)]: () => capabilities.assets.wasm(SAMPLER),
        // Each build of Phonon's runtime, compiled one time for all the Phonon workers.
        [PHONON_WASM.one]: async () => (await liveVoices(capabilities)).phononModule(capabilities, "one"),
        [PHONON_WASM.threads]: async () => (await liveVoices(capabilities)).phononModule(capabilities, "threads"),
      },
      // The files of the voices and of the music, which the catalog of the site list pins.
      unlisted: (name) => {
        const sha256 = hostedSha256(name);
        if (sha256 == null) return undefined;
        return async () => (await liveVoices(capabilities)).sharedHostedFile(capabilities, sha256);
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
