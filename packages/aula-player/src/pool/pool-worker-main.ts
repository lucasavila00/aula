// The code of a worker of the player's pool (pool-worker.ts imports it). The entry chunk
// `pool-worker-main` of the app's build (vite.ts), so the build task shares the modules
// of `@beff/aula` with the entry chunk `aula`, which the repository's bundles import.
//
// It runs the task modules of the player (`TaskModules`): the cues of the narration (cue-task.ts of
// aula-voice), the build (build-task.ts) and the frames
// (render-task.ts). Each task gets the narrators of this worker: aula-voice and each Phonon voice,
// each loaded on its first cue from the files that the page downloaded (`hostedFileName`). The worker of
// the module `cue-threads` runs Phonon's thread build; the others its one-thread build. The page
// compiles each build one time and posts the module (phonon-wasm.ts). The worker's `assets` are
// the page's: each compiled wasm module (the engine's core modules, the sampler) and each file of
// aula's packages (the core of the engine) that the page shares, and each hosted file (a G2P model, a stem of the music)
// that the page downloads, asked for on its first use. MathJax (`tex`) loads when a run of the
// build first opens, after the engine.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { fault, importTex, memoryStorage, once, parseJson, type RunStorageCapability } from "aula-engine";
import { PROVIDED_IMPORTS, type LoadFile, type VoiceLike, type RepositoryFiles } from "aula-project";
import { type CloudCues, type CloudCuesCapability, playerNarrator, type PhononCapability } from "aula-voice";

import type { BuildStart, BuildTaskIo } from "../build/build-task.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, ToBuild } from "../build/protocol.ts";
import { fetchPlayerFile, playerFile } from "../player-file.ts";
import { portNarrator } from "../narrator/port.ts";
import { workerCrash } from "./worker-crash.ts";
import type { NarratorCapability } from "./pool-browser.ts";
import type { TaskModules } from "./tasks.ts";
import { PAINT_TIMES } from "../render/protocol.ts";
import { HOST_DATA, hostedFileName, packagedName, SITE_ROOT, wasmName } from "./voice-files.ts";
import type { PageHost } from "../host-data.ts";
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

/** The ports of the build: `open` (build-task.ts) gives them to the `ports` capability when the
 * build opens. The build's four capabilities wait for this slot and read it. */
const buildPorts = Promise.withResolvers<BuildStart>();

/** The build's ports once the slot is filled, for the capabilities that have no promise (`stage`
 * and `voice.workers`). */
let openBuild: BuildStart | null | undefined = null;

/** The values of this worker: they live as long as the worker. */
const runStorage = memoryStorage();

/** The bytes of the shared value `name` of the page. */
const sharedBytes = async (name: string): Promise<Uint8Array> => bytesOf(await (await page.promise)(name));

/** The value that the page shared as `name`. */
const shared = async (name: string): Promise<unknown> => (await page.promise)(name);

/** The site root, from the page (`SITE_ROOT`): the URL of this worker is no place of the site (a
 * card starts it from a `blob:` URL, and its player files are not in the site). */
const siteRoot = async (): Promise<URL> => new URL(String(await shared(SITE_ROOT)));

/** True in the worker of the module `cue-threads`: it runs no other task module of the cues. */
let threads = false;

/** The compiled module of a build of Phonon, from the page. */
const compiled = (name: string) => async () => sharedModule(await shared(name), name);

/** Posts a message of the build to the page, on its port. */
const postBuild = (build: BuildStart, message: FromBuild, transfer: Transferable[]): void => {
  build.port.postMessage(message, transfer);
};

/** The questions about the page's files that wait for their answer, by their id. */
let asked = 0;
const answers = new Map<number, (answer: FilesAnswer) => void>();
const ask = (question: FilesQuestion): Promise<FilesAnswer> => {
  const send = (build: BuildStart): Promise<FilesAnswer> => {
    const id = asked++;
    const { promise, resolve } = Promise.withResolvers<FilesAnswer>();
    answers.set(id, resolve);
    postBuild(build, { kind: "files", id, question }, []);
    return promise;
  };
  return openBuild == null ? buildPorts.promise.then(send) : send(openBuild);
};

/** The page's files: the page answers each question. */
const files: RepositoryFiles = {
  videos: async () => {
    const answer = await ask({ kind: "videos" });
    if (answer.kind !== "videos") throw new Error(`the page answered ${answer.kind} to a question of the site list`);
    return answer.result;
  },
  file: async (video, path) => {
    const answer = await ask({ kind: "file", video, path });
    if (answer.kind !== "file")
      throw new Error(`the page answered ${answer.kind} to a read of ${path} of the video ${video}`);
    return answer.bytes;
  },
};

/** The ports of the build, or the slot when the build has not opened yet. */
const whenOpened = async (): Promise<BuildStart> => openBuild ?? (await buildPorts.promise);

/** Puts the module of each package that the player provides (`provided-<hash>.json`, vite.ts) at `globalThis[Symbol.for("aula-provide:<package>")]`, one time: the module of
 * the package in each video bundle reads it there. */
async function putProvided(): Promise<void> {
  const list = new URL(/* @vite-ignore */ AULA_FILE_PROVIDED, import.meta.url).href;
  const response = await fetchPlayerFile(list, (url) => fetch(url));
  const json = parseJson(await response.text());
  if (json._tag === "Left") throw json.left;
  const modules: Readonly<Record<string, { file: string }>> = Object(json.right);
  for (const [name, key] of Object.entries(PROVIDED_IMPORTS)) {
    const file = modules[name]?.file ?? fault(`the player's list of provided modules has no ${name}`);
    const url = new URL(file, list).href;
    Reflect.set(globalThis, Symbol.for(key), await playerFile(url, () => import(/* @vite-ignore */ url)));
  }
}
/** The provided modules, put one time for the worker. */
const getProvidedMemoized = (capabilities: Capabilities<RunStorageCapability>): Promise<void> =>
  once(capabilities, "provided-modules", putProvided);

// The files of the bundle of a video, by their URLs from the site root (`<video>/code/…`, ADR
// 16), which the page gives (`siteRoot`): the site list can give a bundle at any path or origin.
// The code of a bundle imports each provided package from a module of its own bundle, which reads
// the module that `putProvided` put on `globalThis` (a worker reads no import map), so it shares this
// worker's engine.
const modules: LoadFile = async (path) => {
  await getProvidedMemoized(capabilities);
  const url = new URL(path, await siteRoot()).href;
  return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
};

/** The finished cues of the prepared voices of the page (cloud.ts of aula-voice), from the host
 * data that the page shares (`HOST_DATA`): an error on a page that has none. */
async function readCloudCues(): Promise<CloudCues> {
  // The page shares its `PageHost` (src/host-data.ts), or null.
  const narration: unknown = Reflect.get(Object(await shared(HOST_DATA)), "narration");
  if (narration == null) throw new Error("only a host has finished cues: the page has no host data");
  const field = (name: keyof PageHost["narration"]): string => String(Reflect.get(Object(narration), name));
  return {
    read: async (hash) => {
      const cue = await fetch(new URL(hash, field("cueFolder")));
      if (!cue.ok) throw new Error(`aula-cloud has no cue ${hash} (HTTP ${String(cue.status)})`);
      return new Uint8Array(await cue.arrayBuffer());
    },
  };
}
/** The finished cues, read one time for the worker (`readCloudCues`). */
const getCloudCuesMemoized = (capabilities: Capabilities<RunStorageCapability>): Promise<CloudCues> =>
  once(capabilities, "cloud-cues", readCloudCues);

/** The narrator of the build, over the port that the page gives in `BuildStart`. */
const getBuildVoiceMemoized = (capabilities: Capabilities<RunStorageCapability>, build: BuildStart): VoiceLike =>
  once(capabilities, "build-voice", () => portNarrator(build.narrator, build.workers));

/** The root bag of this worker: the page's files, the clock, the values of the run, MathJax, the
 * Phonon runtime, the finished cues of the prepared voices, the narrator of each voice,
 * which loads on its first cue, and the build's
 * capabilities over the ports of its `BuildStart` slot. */
const capabilities: Capabilities<BuildTaskIo | CloudCuesCapability | NarratorCapability | PhononCapability> =
  Capabilities.create<BuildTaskIo | CloudCuesCapability | NarratorCapability | PhononCapability>({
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
      after: (seconds, then) => {
        const id = setTimeout(then, seconds * 1000);
        return {
          [Symbol.dispose]: () => {
            clearTimeout(id);
          },
        };
      },
    },
    tex: importTex,
    voice: {
      speak: async (cue, voice) => getBuildVoiceMemoized(capabilities, await whenOpened()).speak(cue, voice),
      workers: (family) => {
        if (openBuild == null) throw new Error("the build has not opened");
        return getBuildVoiceMemoized(capabilities, openBuild).workers(family);
      },
    },
    repository: files,
    modules,
    stage: (stage) => {
      const send = (build: BuildStart): void => {
        postBuild(build, { kind: "stage", stage }, []);
      };
      if (openBuild == null) void buildPorts.promise.then(send);
      else send(openBuild);
    },
    ports: (build) => {
      openBuild = build;
      build.port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
        const message = event.data;
        if (message.kind !== "files") return;
        const answer = answers.get(message.id);
        answers.delete(message.id);
        answer?.(message.answer);
      });
      buildPorts.resolve(build);
    },
    phonon: () =>
      threads
        ? threadRuntime(
            compiled(PHONON_WASM.threads),
            navigator.hardwareConcurrency,
            THREADS,
            () => import("phonon-tts/raw-threads"),
          )
        : oneThreadRuntime(compiled(PHONON_WASM.one)),
    cloudCues: () => getCloudCuesMemoized(capabilities),
    narrator: { of: (voice, language) => playerNarrator(capabilities, voice, language) },
  });

// The milliseconds of each paint of the render task, for a benchmark (`pnpm bench:fps`).
Object.defineProperty(self, "aulaPaintTimes", { get: () => runStorage.get(PAINT_TIMES) });

/** Serves the tasks of this worker. `early` are the messages that came before this module
 * loaded (pool-worker.ts kept them): they go first to the listener of the messages. It opens the
 * run of the worker one time, for the life of the worker: the job of the page's shared values
 * answers the engine's asks while the run opens, and a task of a known module waits for the run
 * before it loads its module (an unknown module fails at once). `ready` runs once the listeners
 * are attached and the run is open. */
export async function start(early: readonly MessageEvent[], ready: () => void): Promise<void> {
  /** Resolves when the run of the worker is open: a task loads its module after it. */
  const opened = Promise.withResolvers<void>();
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
        await opened.promise;
        if (module === "cue-threads") threads = true;
        return { ...(await MODULES[module]()) };
      },
      services: (pageShared) => {
        page.resolve(pageShared);
        return capabilities;
      },
      describe: (error) => workerCrash(capabilities, error),
    },
  );
  await using _aulaRun = await videoRun(capabilities);
  opened.resolve();
  ready();
  // The run stays open for the life of the worker.
  await new Promise<never>(() => undefined);
}
