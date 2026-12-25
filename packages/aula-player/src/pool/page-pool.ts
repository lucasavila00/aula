// The worker pool of the page (pool-browser.ts), made from the bag of the page on its first use and
// kept in its `runStorage`. Each worker of the app is on the pool: the build (src/build/build-task.ts:
// the bundles, the engine, the narration, off the page's thread) and the frames
// (src/render/render-task.ts) are tasks with an affinity, each on a worker of its own; each sentence
// that the live voice speaks is a task (sentence-task.ts of aula-voice) on the next free worker.
//
// A worker asks the page for a shared value on its first use: the page compiles the engine one
// time, and reads each G2P data file and the weight file one time, when a
// worker first asks for it. It posts a copy to each worker that asks. The values of the live voice
// come from the code that only a page whose browser speaks loads (`liveVoices`).

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";
import { type HttpCapability, type LogCapability, SAMPLER } from "aula-engine/capability";
import { browserSize, type Pool } from "aula-project";
import { CrashError } from "aula-ui/crash";

import type { DocumentCapability, FilesCapability, PageAssetsCapability, ThreadCapability } from "../capabilities.ts";
import { liveVoices } from "../narrator/live.ts";
import { browserPool } from "./pool-browser.ts";
import { hostedSha256, SAMPLER_NAME, SITE_ROOT } from "./voice-files.ts";

/** What the pool of the page is made from. */
export type PagePoolCapabilities = Capabilities<
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The workers of the pool that speak: the build has at most this many sentences in work, so no sentence waits in
 * the queue of the pool. */
export const narratorWorkers = (capabilities: Capabilities<ThreadCapability>): number =>
  browserSize(capabilities.thread.cores, capabilities.thread.memory);

/** The name of each worker of the pool (in the browser's tools). */
const POOL_WORKER = "aula-pool";

/** The worker pool of the page, made on its first use. A worker that stopped with an error stops
 * the app: the error goes to the page's handler. */
export function getPoolMemoized(capabilities: PagePoolCapabilities): Pool {
  return once(capabilities, "pool", () =>
    browserPool({
      worker: () => capabilities.thread.start(POOL_WORKER),
      script: capabilities.thread.script,
      size: narratorWorkers(capabilities),
      shared: {
        [SITE_ROOT]: async () => {
          const files = capabilities.files.files();
          if (files == null) throw new Error("the page has no site files: no site root for a worker");
          return files.root;
        },
        [SAMPLER_NAME]: () => capabilities.assets.wasm(SAMPLER),
      },
      // The core modules of the engine, and the files of the live voice and of the music.
      unlisted: (name) => {
        const sha256 = hostedSha256(name);
        return async () => {
          const live = await liveVoices(capabilities);
          return sha256 == null ? live.engineModule(capabilities, name) : live.sharedHostedFile(capabilities, sha256);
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
