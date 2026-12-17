// The code of a worker of the player's pool (pool-worker.ts imports it). The entry chunk
// `assets/<id>/pool-worker.js` of the app's build (vite.ts), so the build task shares the modules
// of `@beff/aula` with `assets/<id>/aula.js`, which the workspace's bundles import.
//
// It runs the task modules of the player (`TaskModules`): the cues of the narration (cue-task.ts of
// aula-voice, the module of the CLI's pool), the build (build-task.ts) and the frames
// (render-task.ts). Each task gets the narrators of this worker: aula-voice, which loads on its
// first cue from the weight file that the page downloaded, and each Phonon voice (#934), which
// loads on its first cue from the files that the page downloaded (`hostedFileName`). The worker of
// the module `cue-threads` runs Phonon's thread build; the others its one-thread build. The page
// compiles each build one time and posts the module (phonon-wasm.ts). Each task gets the engine of
// this worker (`getEngine`): on its first use, it gets the core modules that the page compiled one
// time. It gets each G2P data file when the engine first needs it (`getG2p`), and the files of the
// tagger of a language on the first tags of the language (`getTagger`). The
// engine of this worker loads with no compile of its own. MathJax (`tex`) loads when a run of the
// build first opens, after the engine; the sampler (`getSampler`) on the first render task.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import {
  engineClient,
  importTex,
  Lazy,
  textData,
  type EngineCapability,
  type G2pCapability,
  type LaziesCapability,
  type SamplerCapability,
  type TaggerCapability,
  type TexCapability,
  type TextFilesCapability,
} from "aula-engine";
import { compileSampler } from "aula-engine/capability";
import { narratorsOf, TAGGER_FILES } from "aula-voice";
import type { PinnedFile } from "aula-voice";

import { workerCrash } from "./worker-crash.ts";
import type { NarratorCapability } from "./pool-browser.ts";
import type { TaskModules } from "./tasks.ts";
import { g2pFileName, hostedFileName } from "./voice-files.ts";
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

/** A record of values by name, or an empty one. */
const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value != null ? Object.fromEntries(Object.entries(value)) : {};

/** The `shared` of the page: `services` gives it. */
const page = Promise.withResolvers<(name: string) => Promise<unknown>>();

/** The lazies of this worker: they live as long as the worker. */
const lazies = Lazy.scope();

/** The bytes of the shared value `name` of the page. */
const sharedBytes = async (name: string): Promise<Uint8Array> => bytesOf(await (await page.promise)(name));

/** The engine of this worker, made on its first use from the core modules that the page compiled. */
const getEngine = lazies.async(async () => engineClient(record(await (await page.promise)("engine"))));

/** The G2P data and the taggers of the engine: the page reads each file when the engine first
 * needs it. */
const text = textData(
  Capabilities.create<EngineCapability | LaziesCapability | TextFilesCapability>({
    lazies,
    getEngine,
    textFiles: {
      g2pFile: (name) => sharedBytes(g2pFileName(name)),
      taggerFiles: async (language) => ({
        weights: await sharedBytes(hostedFileName(TAGGER_FILES[language].weights)),
        labels: await sharedBytes(hostedFileName(TAGGER_FILES[language].labels)),
      }),
    },
  }),
);

/** MathJax, for the runs of the build. */
const getTex = lazies.async(importTex);

/** The sampler module, for the render tasks. */
const getSampler = lazies.async(() => compileSampler((url) => fetch(url)));

/** True in the worker of the module `cue-threads`: it runs no other task module of the cues. */
let threads = false;

/** Serves the tasks of this worker. `early` are the messages that came before this module
 * loaded (pool-worker.ts kept them): they go first to the listener of the messages. */
export function start(early: readonly MessageEvent[]): void {
  serveWorker(
    Capabilities.create<LaziesCapability>({ lazies }),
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
      services: (shared) => {
        page.resolve(shared);
        /** The compiled module of a build of Phonon, from the page. */
        const compiled = (name: string) => async () => sharedModule(await shared(name), name);
        const parts = {
          getEngine,
          getG2p: text.getG2p,
          aulaVoice: async () => bytesOf(await shared("weights")),
          file: async (file: PinnedFile) => bytesOf(await shared(hostedFileName(file))),
          phonon: () =>
            threads
              ? threadRuntime(
                  compiled(PHONON_WASM.threads),
                  navigator.hardwareConcurrency,
                  THREADS,
                  () => import("phonon-tts/raw-threads"),
                )
              : oneThreadRuntime(compiled(PHONON_WASM.one)),
        };
        return Capabilities.create<
          | EngineCapability
          | G2pCapability
          | LaziesCapability
          | NarratorCapability
          | SamplerCapability
          | TaggerCapability
          | TexCapability
        >({
          ...text,
          lazies,
          narrator: narratorsOf(Capabilities.create<LaziesCapability>({ lazies }), parts),
          getEngine,
          getSampler,
          tex: { async: getTex },
        });
      },
      describe: (error) => workerCrash(getEngine, error),
    },
  );
}
