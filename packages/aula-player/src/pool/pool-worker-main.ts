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
import { printErrors } from "@beff/client";
import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { type CloudVoiceJson, Parsers } from "aula-cloud-core";
import { fault, importTex, memoryStorage, parseJson } from "aula-engine";
import { PROVIDED_IMPORTS, type LoadFile, type VoiceLike, type WorkspaceFiles } from "aula-project";
import { type CloudCues, type CloudCuesCapability, playerNarrator, type PhononCapability } from "aula-voice";

import type { BuildStart, BuildTaskIo } from "../build/build-task.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, ToBuild } from "../build/protocol.ts";
import { portNarrator } from "../narrator/port.ts";
import { workerCrash } from "./worker-crash.ts";
import type { NarratorCapability } from "./pool-browser.ts";
import type { TaskModules } from "./tasks.ts";
import { PAINT_TIMES } from "../render/protocol.ts";
import { hostedFileName, packagedName, SITE_ROOT, wasmName } from "./voice-files.ts";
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
const ask = (tree: number, question: FilesQuestion): Promise<FilesAnswer> => {
  const send = (build: BuildStart): Promise<FilesAnswer> => {
    const id = asked++;
    const { promise, resolve } = Promise.withResolvers<FilesAnswer>();
    answers.set(id, resolve);
    postBuild(build, { kind: "files", id, tree, question }, []);
    return promise;
  };
  return openBuild == null ? buildPorts.promise.then(send) : send(openBuild);
};

/** The snapshots of the page's files: the page answers each question from the files of its
 * snapshot. */
let trees = 0;
const files = (): WorkspaceFiles => {
  const tree = trees++;
  return {
    videos: async () => {
      const answer = await ask(tree, { kind: "videos" });
      if (answer.kind !== "videos") throw new Error(`the page answered ${answer.kind} to a question of the site list`);
      return answer.result;
    },
    file: async (video, path) => {
      const answer = await ask(tree, { kind: "file", video, path });
      if (answer.kind !== "file")
        throw new Error(`the page answered ${answer.kind} to a read of ${path} of the video ${video}`);
      return answer.bytes;
    },
  };
};

/** The ports of the build, or the slot when the build has not opened yet. */
const whenOpened = async (): Promise<BuildStart> => openBuild ?? (await buildPorts.promise);

/** Puts the module of each package that the player provides (`provided.json` of the build's
 * folder, vite.ts) at `globalThis[Symbol.for("aula-provide:<package>")]`, one time: the module of
 * the package in each video bundle reads it there. */
async function putProvided(folder: string): Promise<void> {
  const json = parseJson(await (await fetch(new URL("provided.json", folder))).text());
  if (json._tag === "Left") throw json.left;
  const modules: Readonly<Record<string, { file: string }>> = Object(json.right);
  for (const [name, key] of Object.entries(PROVIDED_IMPORTS)) {
    const file = modules[name]?.file ?? fault(`the player's provided.json has no ${name}`);
    Reflect.set(globalThis, Symbol.for(key), await import(/* @vite-ignore */ new URL(file, folder).href));
  }
}
let provided: Promise<void> | null | undefined = null;
const provide = (folder: string): Promise<void> => (provided ??= putProvided(folder));

// The files of the bundle of a video, by their URLs from the site root (`<video>/code/…`, ADR
// 16), which the page gives (`siteRoot`): the site list can give a bundle at any path or origin.
// The code of a bundle imports each provided package from a module of its own bundle, which reads
// the module that `provide` put on `globalThis` (a worker reads no import map), so it shares this
// worker's engine.
const modules: LoadFile = async (path) => {
  const build = await whenOpened();
  await provide(build.folder);
  const url = new URL(path, await siteRoot()).href;
  return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
};

/** The file of the site root where aula-cloud describes the finished cues of the voice of aula-cloud
 * (`{ "voice", "build", "cues" }`), and the folder of each cue (`aula-cue/<hash>`). Another host has
 * neither. */
const CLOUD_VOICE_FILE = "aula-cloud-voice.json";

/** The finished cues of the voice of aula-cloud of the page (cloud.ts of aula-voice): an error on a page that
 * aula-cloud does not serve. */
async function readCloudCues(): Promise<CloudCues> {
  const root = await siteRoot();
  const response = await fetch(new URL(CLOUD_VOICE_FILE, root));
  if (!response.ok) {
    throw new Error(
      `only aula-cloud has the cues of its voice: the page has no ${CLOUD_VOICE_FILE} (HTTP ${String(response.status)})`,
    );
  }
  const json = parseJson(await response.text());
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.CloudVoiceJson.safeParse(json.right);
  if (!parsed.success) {
    throw new Error(`${CLOUD_VOICE_FILE} of aula-cloud: ${printErrors(parsed.errors)}`);
  }
  const data: CloudVoiceJson = parsed.data;
  return {
    voice: data.voice,
    build: data.build,
    read: async (hash) => {
      const cue = await fetch(new URL(`aula-cue/${hash}`, root));
      if (!cue.ok) throw new Error(`aula-cloud has no cue ${hash} (HTTP ${String(cue.status)})`);
      return new Uint8Array(await cue.arrayBuffer());
    },
  };
}
let cloudCues: Promise<CloudCues> | null | undefined = null;

/** The narrator of the build, over the port that the page gives in `BuildStart`. */
let buildVoice: VoiceLike | null | undefined = null;
const voiceOf = (build: BuildStart): VoiceLike => (buildVoice ??= portNarrator(build.narrator, build.workers));

/** The root bag of this worker: the page's files, the clock, the values of the run, MathJax, the
 * Phonon runtime, the finished cues of the voice of aula-cloud, the narrator of each voice,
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
    voice: {
      speak: async (cue, voice) => voiceOf(await whenOpened()).speak(cue, voice),
      workers: (provider) => {
        if (openBuild == null) throw new Error("the build has not opened");
        return voiceOf(openBuild).workers(provider);
      },
    },
    workspace: { open: files },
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
    cloudCues: () => (cloudCues ??= readCloudCues()),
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
  await using aulaRun = await videoRun(capabilities);
  opened.resolve();
  ready();
  // The run stays open for the life of the worker.
  await new Promise<never>(() => undefined);
}
