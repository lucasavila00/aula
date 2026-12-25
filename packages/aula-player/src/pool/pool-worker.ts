// A worker of the player's pool, an entry file (pool-browser.ts starts it): the entry chunk `pool-worker` of the
// app's build (vite.ts), so the build task shares the modules
// of `@beff/aula` with the entry chunk `aula`, which the repository's bundles import.
//
// It runs the task modules of the player (`TaskModules`): the speech of a sentence (sentence-task.ts of
// aula-voice), the build (build-task.ts) and the frames
// (render-task.ts). The speech task has the live narrator of the language, loaded on its first sentence from the
// weight file that the page downloaded (`hostedFileName`). The worker's `assets` are
// the page's: each compiled wasm module (the engine's core modules, the sampler) that the page
// shares, and each hosted file (a G2P model, a stem of the music)
// that the page downloads, asked for on its first use. MathJax (`tex`) loads when the
// build opens a video, or draws a thumbnail, that has a formula.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { fault, type FileUrl, importTex, memoryStorage, once, parseJson, type RunStorageCapability } from "aula-engine";
import { WASM_FILES } from "aula-engine/core-files";
import { PROVIDED_IMPORTS, type LoadFile, type VoiceLike, type RepositoryFiles } from "aula-project";

import type { BuildStart, BuildTaskIo } from "../build/build-task.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, ToBuild } from "../build/protocol.ts";
import { fetchPlayerFile, playerFile } from "../player-file.ts";
import { portNarrator } from "../narrator/port.ts";
import { workerCrash } from "./worker-crash.ts";
import type { TaskModules } from "./tasks.ts";
import { PAINT_TIMES } from "../render/protocol.ts";
import { hostedFileName, SITE_ROOT, wasmName } from "./voice-files.ts";
import { serveWorker } from "./serve.ts";
import { workerClock, workerScope } from "./worker-scope.ts";
import { sharedModule } from "./wasm.ts";

/** The task modules, by name: each loads on its first task. */
const MODULES: { readonly [M in Exclude<keyof TaskModules, "saved">]: () => Promise<TaskModules[M]> } = {
  speech: () => import("aula-voice/sentence-task"),
  build: () => import("../build/build-task.ts"),
  render: () => import("../render/render-task.ts"),
};

const isModule = (name: string): name is keyof typeof MODULES => Object.hasOwn(MODULES, name);

/** Bytes that the page shared: a copy for this worker. */
const bytesOf = (value: unknown): Uint8Array => {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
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

/** The value that the page shared as `name`. */
const shared = async (name: string): Promise<unknown> => (await page.promise)(name);

/** The site root, from the page (`SITE_ROOT`): the URL of this worker is no place of the site (a
 * card starts it from a `blob:` URL, and its player files are not in the site). */
const siteRoot = async (): Promise<URL> => new URL(String(await shared(SITE_ROOT)));

/** The name of the wasm file of aula's packages at `url`. */
const fileName = (url: FileUrl): string =>
  Object.entries(WASM_FILES).find(([, file]) => file.href === url.href)?.[0] ??
  fault(`${url.href} is no file of aula's packages`, "report it");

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

/** The narrator of the build, over the port that the page gives in `BuildStart`. */
const getBuildVoiceMemoized = (
  capabilities: Capabilities<RunStorageCapability>,
  build: BuildStart,
): VoiceLike["speak"] => once(capabilities, "build-voice", () => portNarrator(build.narrator));

/** The root bag of this worker: the page's files, the clock, the values of the run, MathJax and the build's
 * capabilities over the ports of its `BuildStart` slot. */
const capabilities: Capabilities<BuildTaskIo> = Capabilities.create<BuildTaskIo>({
  runStorage,
  assets: {
    wasm: async (url) => sharedModule(await shared(wasmName(fileName(url))), url.href),
    hosted: async (file) => {
      const value = await shared(hostedFileName(file));
      if (typeof value === "object" && value != null && "failed" in value)
        return { _tag: "Left" as const, left: String(value.failed) };
      return { _tag: "Right" as const, right: bytesOf(value) };
    },
  },
  clock: workerClock,
  tex: importTex,
  voice: {
    speak: async (...request) => getBuildVoiceMemoized(capabilities, await whenOpened())(...request),
    get workers() {
      return (openBuild ?? fault("the build has not opened")).workers;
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
});

// The milliseconds of each paint of the render task, for a benchmark (`pnpm bench:fps`).
Object.defineProperty(self, "aulaPaintTimes", { get: () => runStorage.get(PAINT_TIMES) });

/** Resolves when the run of the worker is open: a task loads its module after it. The page's shared values answer the
 * engine's asks while the run opens. */
const opened = Promise.withResolvers<void>();
serveWorker(capabilities, workerScope, {
  load: async (module) => {
    if (!isModule(module)) throw new Error(`the player's pool has no task module ${module}`);
    await opened.promise;
    return { ...(await MODULES[module]()) };
  },
  services: (pageShared) => {
    page.resolve(pageShared);
    return capabilities;
  },
  describe: (error) => workerCrash(capabilities, error),
});
await using _aulaRun = await videoRun(capabilities, "later");
opened.resolve();
// The run stays open for the life of the worker.
await new Promise<never>(() => undefined);
