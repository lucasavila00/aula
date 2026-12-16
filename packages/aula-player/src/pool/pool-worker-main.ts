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
// compiles each build one time and posts the module (phonon-wasm.ts). Before the first task of a module that
// loads the engine (the build, the cues), the worker gets the core modules that the page compiled
// one time (`compileEngineModules`), and each G2P data file when its engine first needs it
// (`readG2pFile` of the page): the engine of this worker loads with no compile of its own.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { useEngineModules, useG2pFiles, useTaggerFiles } from "aula-engine";
import { narratorsOf, TAGGER_FILES } from "aula-voice";
import type { PinnedFile } from "aula-voice";

import { plainFrames, workerCrash } from "../crash.ts";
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

/** The task modules that load the engine. */
const ENGINE: ReadonlySet<string> = new Set(["cue", "cue-threads", "build", "render"]);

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

/** Gets the engine's files from the page, one time: set by `services`. */
let engineFiles: () => Promise<void> = async () => undefined;

/** True in the worker of the module `cue-threads`: it runs no other task module of the cues. */
let threads = false;

/** Serves the tasks of this worker. `early` are the messages that came before this module
 * loaded (pool-worker.ts kept them): they go first to the listener of the messages. */
export function start(early: readonly MessageEvent[]): void {
  serveWorker(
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
        if (ENGINE.has(module)) await engineFiles();
        return { ...(await MODULES[module]()) };
      },
      services: (shared) => {
        let given: Promise<void> | undefined | null;
        engineFiles = () => {
          given ??= shared("engine").then((modules) => {
            useEngineModules(record(modules));
            // The G2P data files: the page reads each when the engine first needs it.
            useG2pFiles(async (name) => bytesOf(await shared(g2pFileName(name))));
            // The tagger of a language: the page downloads its files when the engine first
            // needs the tags of the language (`initTagger`), not before.
            useTaggerFiles(async (language) => ({
              weights: bytesOf(await shared(hostedFileName(TAGGER_FILES[language].weights))),
              labels: bytesOf(await shared(hostedFileName(TAGGER_FILES[language].labels))),
            }));
          });
          return given;
        };
        /** The compiled module of a build of Phonon, from the page. */
        const compiled = (name: string) => async () => sharedModule(await shared(name), name);
        const parts = {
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
          // The clock of the work of each speech (`Speech.work`, #1394).
          now: () => performance.now(),
        };
        return Capabilities.create<NarratorCapability>({ narrator: narratorsOf(parts) });
      },
      describe: (error) => workerCrash(error, plainFrames),
    },
  );
}
