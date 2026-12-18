// The code of a worker of the player's pool (pool-worker.ts imports it). The entry chunk
// `assets/<id>/pool-worker.js` of the app's build (vite.ts), so the build task shares the modules
// of `@beff/aula` with `assets/<id>/aula.js`, which the workspace's bundles import.
//
// It runs the task modules of the player (`TaskModules`): the cues of the narration (cue-task.ts of
// aula-voice, the module of the CLI's pool), the build (build-task.ts) and the frames
// (render-task.ts). Each task gets the narrators of this worker: aula-voice and each Phonon voice,
// each loaded on its first cue from the files that the page downloaded (`hostedFileName`). The worker of
// the module `cue-threads` runs Phonon's thread build; the others its one-thread build. The page
// compiles each build one time and posts the module (phonon-wasm.ts). The worker's `assets` are
// the page's: each compiled wasm module (the engine's core modules, the sampler) and each file of
// aula's packages (the G2P data) that the page shares, and each hosted file (the taggers' files)
// that the page downloads, asked for on its first use. MathJax (`tex`) loads when a run of the
// build first opens, after the engine.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import {
  type AssetsCapability,
  importTex,
  type RunStorageCapability,
  type TexCapability,
  memoryStorage,
} from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";
import { voiceNarrator, type PhononCapability } from "aula-voice";

import { workerCrash } from "./worker-crash.ts";
import type { NarratorCapability } from "./pool-browser.ts";
import type { TaskModules } from "./tasks.ts";
import { PAINT_TIMES } from "../render/protocol.ts";
import { hostedFileName, packagedName, wasmName } from "./voice-files.ts";
import { serveWorker } from "./serve.ts";
import { oneThreadRuntime, THREADS, threadRuntime } from "./phonon-runtime.ts";
import { PHONON_WASM, sharedModule } from "./phonon-wasm.ts";

/** The task modules, by name: each loads on its first task. */
const MODULES: { readonly [M in keyof TaskModules]: () => Promise<TaskModules[M]> } = {
  cue: () => import("aula-voice/cue-task"),
  "cue-threads": () => import("aula-voice/cue-task"),
  build: () => import("../build/build-task.ts"),
  render: () => import("../render/render-task.ts"),
};

const isModule = (name: string): name is keyof TaskModules => Object.hasOwn(MODULES, name);

/** Bytes that the page shared: an ArrayBuffer (a copy for this worker) or a SharedArrayBuffer (the
 * page is isolated). */
const bytesOf = (value: unknown): Uint8Array => {
  if (value instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer))
    return new Uint8Array(value);
  throw new Error("the page shared no bytes");
};

/** The `shared` of the page: `services` gives it. */
const page = Promise.withResolvers<(name: string) => Promise<unknown>>();

/** The values of this worker: they live as long as the worker. */
const runStorage = memoryStorage();

/** The bytes of the shared value `name` of the page. */
const sharedBytes = async (name: string): Promise<Uint8Array> => bytesOf(await (await page.promise)(name));

/** The value that the page shared as `name`. */
const shared = async (name: string): Promise<unknown> => (await page.promise)(name);

/** True in the worker of the module `cue-threads`: it runs no other task module of the cues. */
let threads = false;

/** The compiled module of a build of Phonon, from the page. */
const compiled = (name: string) => async () => sharedModule(await shared(name), name);

/** The root bag of this worker: the page's files, the clock, the values of the run, MathJax, the
 * Phonon runtime and the narrator of each voice, which loads on its first cue. */
const capabilities: Capabilities<
  AssetsCapability | ClockCapability | RunStorageCapability | NarratorCapability | PhononCapability | TexCapability
> = Capabilities.create<
  AssetsCapability | ClockCapability | RunStorageCapability | NarratorCapability | PhononCapability | TexCapability
>({
  runStorage,
  assets: {
    packaged: (url) => sharedBytes(packagedName(url)),
    wasm: async (url) => sharedModule(await shared(wasmName(url)), url.href),
    hosted: async (file) => {
      const value = await shared(hostedFileName(file));
      if (typeof value === "object" && value != null && "failed" in value)
        return { _tag: "Left" as const, left: String(value.failed) };
      return { _tag: "Right" as const, right: bytesOf(value) };
    },
  },
  clock: {
    now: () => performance.now(),
    wall: () => Date.now(),
    timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
    pause: () =>
      new Promise<void>((done) => {
        setTimeout(done, 0);
      }),
    after: (seconds, then) => {
      const id = setTimeout(then, seconds * 1000);
      return {
        [Symbol.dispose]: () => {
          clearTimeout(id);
        },
      };
    },
  },
  tex: { async: importTex },
  phonon: () =>
    threads
      ? threadRuntime(
          compiled(PHONON_WASM.threads),
          navigator.hardwareConcurrency,
          THREADS,
          () => import("phonon-tts/raw-threads"),
        )
      : oneThreadRuntime(compiled(PHONON_WASM.one)),
  narrator: { of: (voice, language) => voiceNarrator(capabilities, voice, language) },
});

// The milliseconds of each paint of the render task, for a benchmark (`pnpm bench:fps`).
Object.defineProperty(self, "aulaPaintTimes", { get: () => runStorage.get(PAINT_TIMES) });

/** Serves the tasks of this worker. `early` are the messages that came before this module
 * loaded (pool-worker.ts kept them): they go first to the listener of the messages. It opens the
 * run of the worker one time, for the life of the worker. `ready` runs once the listeners are
 * attached. */
export async function start(early: readonly MessageEvent[], ready: () => void): Promise<void> {
  await using aulaRun = await videoRun(capabilities);
  serveWorker(
    capabilities,
    {
      postMessage: (message, transfer) => {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
        self.postMessage(message, { transfer });
      },
      addEventListener: (type: string, listener: (event: never) => void) => {
        // The listeners of `WorkerScope` take the events of these types.
        Reflect.apply(self.addEventListener, self, [type, listener]);
        if (type === "message") for (const event of early) Reflect.apply(listener, undefined, [event]);
      },
      close: () => {
        self.close();
      },
    },
    {
      load: async (module) => {
        if (!isModule(module)) throw new Error(`the player's pool has no task module ${module}`);
        if (module === "cue-threads") threads = true;
        return { ...(await MODULES[module]()) };
      },
      services: (pageShared) => {
        page.resolve(pageShared);
        return capabilities;
      },
      describe: (error) => workerCrash(error),
    },
  );
  ready();
  // The run stays open for the life of the worker.
  await new Promise<never>(() => undefined);
}
