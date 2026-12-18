// The app's browser capabilities, made from the globals that the entry file passes in (`window`):
// time, Web Audio, and the worker pool of the page (src/pool/, #939). Each worker of the app is on
// the pool: the build (src/build/build-task.ts: the bundles, the engine, the narration, off the
// page's thread) and the frames (src/render/render-task.ts) are tasks with an affinity, each on a
// worker of its own; each cue of the narration is a task (cue-task.ts of aula-voice) on
// the next free worker. `createApp` is the whole app.
//
// The voices (#934): a page that is not cross-origin isolated after its one isolation reload
// shows the error screen and plays nothing (#1315); there is no fallback voice. The page downloads
// the files of a Phonon voice when a worker asks for them (its first
// cue), keeps them in Cache Storage, and shares them with the workers. The first cue of a Phonon
// voice runs on a worker of its own with Phonon's thread build (`cue-threads`), so its first
// sentence plays sooner; the other cues run on the pool with the one-thread build.

import {
  type AssetsCapability,
  catalogVoice,
  getEngineModulesMemoized,
  type FileUrl,
  hasTagger,
  Lazy,
  memoryStorage,
  type NarrationCatalog,
  once,
  type PinnedFile,
  TAGGER_FILES,
  type Voice,
} from "aula-engine";
import { Capabilities } from "@beff/diy";
import { type ClockCapability, CORE, PACKAGED_FILES, SAMPLER } from "aula-engine/capability";
import type { RunOptions } from "aula-project";

import { type App, type AppCapability, pageApp } from "./app.ts";
import { keepAsset } from "./asset-cache.ts";
import { CrashError, crashOf, ForeignError, placeStack, placeText } from "./crash.ts";
import { StaleBundleError } from "./site-bundle.ts";
import type { FilesModule } from "./capabilities.ts";
import { ISOLATION_FAIL_MARK, RELOAD_MARK } from "./isolation/register.ts";
import { namedByUrl, phononFiles, readWithProgress } from "./narrator/download.ts";
import { pageData } from "./page-data.ts";
import { serveNarrator } from "./narrator/serve.ts";
import { Splash } from "./splash/splash.ts";
import { uiStrings } from "aula-site";
import { type SettingStore, siteStore } from "./settings.ts";
import { voiceLoads } from "./narrator/voice-load.ts";
import { browserPool, browserSize, phononWorkers } from "./pool/pool-browser.ts";
import { browserTask } from "./pool/tasks.ts";
import { hostedFileName, hostedSha256, packagedName, wasmName } from "./pool/voice-files.ts";
import { compileWasm, PHONON_WASM } from "./pool/phonon-wasm.ts";
import { screenWake } from "./wake.ts";
import { webAudio } from "./webaudio.ts";
// oxlint-disable-next-line import/default -- Vite gives the URL of the bundled module of the worklet
import playerWorklet from "./player-worklet.ts?worker&url";
// The SIMD file of each build of Phonon (no Relaxed SIMD: it can give other bits on another CPU).
import phononOneThread from "phonon-tts/wasm/phonon_tts_simd_bg.wasm?url";
import phononThreads from "phonon-tts/wasm-threads/phonon_tts_simd_bg.wasm?url";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  /** `wakeLock` is undefined in a browser with no Screen Wake Lock API. `hardwareConcurrency`
   * sets the size of the worker pool. */
  navigator: {
    readonly wakeLock?: WakeLock | null | undefined;
    readonly hardwareConcurrency?: number | null | undefined;
    readonly deviceMemory?: number | null | undefined;
    /** The browser, for the bug report of the error screen. */
    readonly userAgent: string;
    /** The clipboard: the error screen copies its bug report there. A page that is not a secure
     * context has none. */
    readonly clipboard?: { writeText(text: string): Promise<void> } | null | undefined;
  };
  requestAnimationFrame(callback: (time: number) => void): number;
  AudioContext: new (options?: AudioContextOptions | null | undefined) => AudioContext;
  AudioWorkletNode: new (
    context: BaseAudioContext,
    name: string,
    options?: AudioWorkletNodeOptions | null | undefined,
  ) => AudioWorkletNode;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  addEventListener: Window["addEventListener"];
  location: { reload(): void };
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(id: number): void;
  performance: { now(): number };
  /** The time of the wall clock. */
  Date: { now(): number };
  /** Whether the page is cross-origin isolated (src/isolation/): only then can a narrator use
   * WebAssembly threads (`SharedArrayBuffer`), and a page that stays not isolated shows the
   * error screen instead of playing (#1315). */
  crossOriginIsolated: boolean;
  /** The request for aula-voice's weight file: the inline script in the page's head
   * (`voiceScript`, src/narrator/early.ts, written by vite.ts) starts it on the first call, or at
   * the first byte of the HTML on a page that plays a video. Each call gives the same request. */
  aulaVoice?: (() => Promise<Response>) | null | undefined;
  /** The page's Cache Storage and SubtleCrypto (src/asset-cache.ts): undefined when the page is
   * not a secure context. */
  caches?: CacheStorage | null | undefined;
  /** The network: the files of a Phonon voice (#934). */
  fetch(url: string): Promise<Response>;
  crypto: { readonly subtle?: SubtleCrypto | null | undefined };
  /** The player's settings are kept here (src/settings.ts, #1024). An error of the storage goes up. */
  localStorage: SettingStore;
  /** The URLs of the pictures of the stills of an article (#1265). */
  URL: { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void };
}

declare global {
  interface Window {
    aulaVoice?: (() => Promise<Response>) | null | undefined;
  }
}

const SPEAK = browserTask("cue", "speak");
const SPEAK_THREADS = browserTask("cue-threads", "speak");
const OPEN_BUILD = browserTask("build", "open");

/** The workers of the Phonon voices: each one has a copy of the model, so they are few (the memory
 * of a page is not unbounded, and Firefox does not tell it), at most 2 (`phononWorkers`, #1517).
 * The first one runs the thread build. */
const PHONON_WORKERS = ["phonon-threads", "phonon-1"] as const;
const SLIDE_PORT = browserTask("render", "slidePort");

/** The name of each worker of the pool (in the browser's tools). */
const POOL_WORKER = "aula-pool";

/** Makes the app on `platform`, with the entry's files module. `worker` is the URL of a worker of
 * the pool: the entry chunk `assets/<id>/pool-worker.js` (vite.ts), beside the entry file's chunk.
 * This file's code is in a shared chunk in `assets/`, so the entry file gives the URL. It reads no
 * URL: `start` of the app takes the router. */
export function createApp(platform: Platform, files: FilesModule, worker: URL): App {
  const { AudioContext, AudioWorkletNode } = platform;
  const isolated = platform.crossOriginIsolated;
  // The page's data resolves now, against the site root: a relative URL of the weights (`aula
  // web`, `aula site --copy-assets`) is from the root of the site. A click on a video puts the URL
  // of the video in the history, and a page with no `<base>` (the list) then has the video's URL
  // as its base.
  const data = pageData(platform.document);
  // The values of the page, and its local lazies: they live as long as the page.
  const runStorage = memoryStorage();
  const lazies = Lazy.scope();
  /** The download of the file of aula's packages at `url`, which succeeded. */
  const fetched = async (url: FileUrl): Promise<Response> => {
    const response = await platform.fetch(url.href);
    if (!response.ok) throw new Error(`${url.href}: HTTP ${String(response.status)}`);
    return response;
  };
  /** The bytes of the file of aula's packages at `url`. */
  const packaged = async (url: FileUrl): Promise<Uint8Array<ArrayBuffer>> =>
    new Uint8Array(await (await fetched(url)).arrayBuffer());
  /** The port between the build and render workers (#1324): the build worker's end goes with
   * `open`, the render worker's end with the first slide task. The page carries no chapter bytes
   * on it. */
  const getSlidesChannel = lazies.sync(() => new MessageChannel());
  const store = { caches: platform.caches, subtle: platform.crypto.subtle };
  // The splash (src/splash/) is in the page's HTML and stays: it shows the load of the page.
  const splash = new Splash(platform.document, uiStrings(data.language));
  /** The weight file (34 MB): on a page that plays a video, it downloads from the first byte of
   * the HTML, in parallel with the engine. The page reads that request here (and starts it on
   * another page), checks the SHA-256 of the bytes, keeps them in its Cache Storage
   * (src/asset-cache.ts), and gives them to the workers of the cues. The splash shows the
   * download. The weights of the language of the root: the page's data has their URL, their
   * length and their SHA-256. */
  const pageWeights = data.weights;
  const readWeights = async (): Promise<Uint8Array<ArrayBuffer>> => {
    const request = platform.aulaVoice;
    if (!request) throw new Error("the page has no request for aula-voice's weight file");
    const { url } = pageWeights;
    splash.voice("download", 0, null);
    // One try, with no retry: a failure is the error screen, with the URL of the file.
    const response = await namedByUrl(url, request());
    if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
    const bytes = await namedByUrl(
      url,
      readWithProgress(
        response,
        pageWeights.bytes,
        (received, total) => {
          splash.voice("download", received, total);
        },
        () => platform.performance.now(),
        100,
      ),
    );
    const checked = await keepAsset(store, url, bytes, pageWeights.sha256);
    if (checked._tag === "Left") throw new Error(checked.left);
    splash.voice("downloaded", bytes.length, bytes.length);
    return bytes;
  };
  /** The page's weight file, read one time in the run. */
  const getPageWeightsMemoized = (): Promise<Uint8Array<ArrayBuffer>> =>
    once(capabilities, "voice-weights", readWeights);
  /** Bytes for the workers: shared on an isolated page, else copied to each worker that asks. */
  const share = (bytes: Uint8Array<ArrayBuffer>): ArrayBuffer | SharedArrayBuffer => {
    if (!isolated) return bytes.buffer;
    const shared = new Uint8Array(new SharedArrayBuffer(bytes.byteLength));
    shared.set(bytes);
    return shared.buffer;
  };
  /** Shows the load of a voice: the app gives it with the narrator. */
  let showLoad: Parameters<typeof voiceLoads>[0] | null | undefined = null;
  const loads = voiceLoads((load) => {
    showLoad?.(load);
  });
  /** The engine's catalog, from the site bundle: the voices and their files. */
  const catalog = async (): Promise<NarrationCatalog> => {
    const now = files.files();
    if (now == null) throw new Error("the page has no site files: no catalog of the voices");
    return now.catalog();
  };
  /** Runs a cue of `spoken`, and tells the load of the voice. */
  const cue = async <R>(spoken: Voice, run: () => Promise<R>): Promise<R> => {
    loads.asked(spoken);
    try {
      const result = await run();
      loads.answered(spoken);
      return result;
    } finally {
      // A cue that the build dropped (another voice) or that failed: its load no longer shows.
      loads.ended(spoken);
    }
  };
  /** The absolute URL of the hosted file `file`, from the hosted files of the site bundle. */
  const hostedUrl = async (file: PinnedFile): Promise<string> => {
    const now = files.files();
    if (now == null) throw new Error(`the page has no site files: no URL of the hosted file ${file.name}`);
    return now.hostedUrl(file);
  };
  /** The download of a file of a Phonon voice, with the progress of the load of its voice. */
  const voiceFileAt = phononFiles({
    store,
    fetch: (url) => platform.fetch(url),
    now: () => platform.performance.now(),
    progress: (file, received) => {
      loads.progress(file, received);
    },
    share,
  });
  /** The files of the Phonon voices, at their URLs in the site bundle. */
  const voiceFile = async (file: PinnedFile) => voiceFileAt(file, await hostedUrl(file));
  /** The weights and the labels of the tagger of the page's language, by their shared name, at
   * their URLs in the site bundle: a worker asks for them when its engine first needs the tags of
   * the language. A page of a language with no tagger (en) has no tagger files. */
  const pageLanguage = data.language;
  const taggerFile = phononFiles({
    store,
    fetch: (url) => platform.fetch(url),
    now: () => platform.performance.now(),
    progress: () => {},
    share,
  });
  const taggerFiles = !hasTagger(pageLanguage)
    ? {}
    : Object.fromEntries(
        [TAGGER_FILES[pageLanguage].weights, TAGGER_FILES[pageLanguage].labels].map((file) => [
          hostedFileName(file),
          async () => taggerFile(file, await hostedUrl(file)),
        ]),
      );
  /** A file of a voice that is not aula-voice, by its shared name: its pin is in the catalog. */
  const voiceFileNamed = (name: string): (() => Promise<unknown>) | undefined | null => {
    const sha256 = hostedSha256(name);
    if (sha256 == null) return undefined;
    return async () => {
      const voices = (await catalog()).voices.filter((voice) => voice.provider !== "aula");
      const file = voices.flatMap((voice) => voice.files).find((one) => one.sha256 === sha256);
      if (file == null) throw new Error(`no voice has the hosted file ${sha256}`);
      return voiceFile(file);
    };
  };
  /** The workers of the pool, and the Phonon workers: the build has at most this many cues of a
   * voice in work (narrator/port.ts). */
  const workers = {
    aulaVoice: browserSize(platform.navigator.hardwareConcurrency, platform.navigator.deviceMemory),
    phonon: phononWorkers(platform.navigator.hardwareConcurrency ?? 2),
  };
  const pool = browserPool({
    worker: () => new platform.Worker(worker, { type: "module", name: POOL_WORKER }),
    size: workers.aulaVoice,
    // A worker asks for them on its first use: the page compiles the engine one time, and reads
    // each G2P data file and the weight file one time, when a worker first asks for it. A page that is cross-origin isolated shares the bytes with each
    // worker (a SharedArrayBuffer); another page posts a copy to each worker that asks.
    shared: {
      // Each compiled core module of the engine (compiled one time, `getEngineModulesMemoized`) and the
      // sampler module.
      ...Object.fromEntries(
        Object.values(CORE).map((url) => [
          wasmName(url),
          async () => (await getEngineModulesMemoized(capabilities))[url.href],
        ]),
      ),
      [wasmName(SAMPLER)]: () => capabilities.assets.wasm(SAMPLER),
      // Each G2P data file, read when a worker first needs it.
      ...Object.fromEntries(PACKAGED_FILES.map((url) => [packagedName(url), async () => share(await packaged(url))])),
      [hostedFileName(pageWeights)]: async () => share(await getPageWeightsMemoized()),
      // Each build of Phonon's runtime, compiled one time for all the Phonon workers.
      [PHONON_WASM.one]: () => compileWasm(phononOneThread, (url) => platform.fetch(url)),
      [PHONON_WASM.threads]: () => compileWasm(phononThreads, (url) => platform.fetch(url)),
      ...taggerFiles,
    },
    unlisted: voiceFileNamed,
    // A worker that stopped with an error stops the app: the error goes to the page's handler.
    crashed: (crash) => {
      throw new CrashError(crash);
    },
    log: (line) => {
      console.warn(`aula: ${line}`);
    },
  });
  const capabilities = Capabilities.create<AppCapability | AssetsCapability | ClockCapability>({
    runStorage,
    assets: {
      packaged,
      wasm: (url) => compileWasm(url.href, (at) => platform.fetch(at)),
      // The page reads only aula-voice's weight file: a worker asks for the other hosted files.
      hosted: (file) =>
        file.sha256 === pageWeights.sha256
          ? getPageWeightsMemoized()
          : Promise.reject(new Error(`the page reads no hosted file (${file.name}): a worker asks for it`)),
    },
    clock: {
      now: () => platform.performance.now(),
      wall: () => platform.Date.now(),
      timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
      pause: () =>
        new Promise<void>((done) => {
          platform.setTimeout(done, 0);
        }),
      after: (seconds, then) => {
        const id = platform.setTimeout(then, seconds * 1000);
        return {
          [Symbol.dispose]: () => {
            platform.clearTimeout(id);
          },
        };
      },
    },
    pool,
    // The render worker gets its end of the build-to-render port (#1324) one time: the
    // `slidePort` task installs its listener on the render affinity worker, the same worker every
    // slide task runs on, and messages the build worker sent before then wait in the port itself.
    installSlidePort: lazies.async(() =>
      pool.run(SLIDE_PORT, { port: getSlidesChannel().port2 }, { affinity: "render" }),
    ),
    document: platform.document,
    // The language of the root, from the page's data (#1459), as plain data: it picks
    // the text of the whole app (uiStrings of aula-video resolves it, with fallback).
    language: data.language,
    weights: pageWeights,
    // The voices of the site that speak its language: the dialog of the voices lists only these.
    voices: data.voices,
    // The early isolation script marked the root element when the page will not be isolated and
    // will not load again (#1315): the app shows the error screen before it lists or plays a
    // video. A page whose isolation load again is still to come has no mark yet: it loads again,
    // isolated, and never gets here not isolated. A failure that comes after the app starts
    // reaches the same handler as the early script's throw.
    isolationFailed: !isolated && platform.document.documentElement.hasAttribute(ISOLATION_FAIL_MARK),
    // The settings of this site only (#1528): every site of the origin has its own keys. The base
    // URL is the site root's now, before the URL changes.
    settings: siteStore(platform.localStorage, platform.document.baseURI),
    frame: (callback) => platform.requestAnimationFrame(callback),
    audio: webAudio(
      (options) => new AudioContext(options),
      () => platform.performance.now(),
      { url: playerWorklet, node: (context, name, options) => new AudioWorkletNode(context, name, options) },
    ),
    holdWake: screenWake(platform),
    openBuild: (narrator, voices) => {
      const channel = new MessageChannel();
      // The build lives in its worker: the task only starts it. An error goes up.
      void pool.run(
        OPEN_BUILD,
        {
          port: channel.port1,
          slidePort: getSlidesChannel().port1,
          narrator,
          folder: new URL("./", worker).href,
          voices,
          workers,
        },
        { affinity: "build" },
      );
      return channel.port2;
    },
    blobUrl: async (blob) => {
      const url = platform.URL.createObjectURL(blob);
      const image = platform.document.createElement("img");
      image.src = url;
      await image.decode();
      return url;
    },
    dropUrl: (url) => {
      platform.URL.revokeObjectURL(url);
    },
    // The first cue comes after the build's first project load (and the engine's): so the workers
    // of the cues start then, and the engine's first load has the network and the CPU.
    narratorPort: (progress, loading) => {
      showLoad = loading;
      const channel = new MessageChannel();
      /** The cues of the Phonon voices that wait or run on each of their workers. */
      const phononJobs = PHONON_WORKERS.slice(0, workers.phonon).map(() => 0);
      /** Runs a cue of `spoken` on the pool. A Phonon cue runs on the Phonon worker with the fewest
       * cues: the first one has the thread build, so a first sentence plays sooner. */
      const run = <R>(
        spoken: Voice,
        task: (options: RunOptions, threads: boolean) => Promise<R>,
        signal: AbortSignal,
      ) => {
        if (spoken.provider === "aula") return task({ signal }, false);
        const fewest = Math.min(...phononJobs);
        const index = phononJobs.indexOf(fewest);
        phononJobs[index] = fewest + 1;
        return task({ signal, affinity: PHONON_WORKERS[index] ?? "phonon-threads" }, index === 0).finally(() => {
          phononJobs[index] = (phononJobs[index] ?? 1) - 1;
        });
      };
      serveNarrator(
        channel.port1,
        {
          speak: async (words, id, language, text, signal) => {
            const spoken = catalogVoice(await catalog(), id);
            return cue(spoken, () =>
              run(
                spoken,
                (options, threads) =>
                  pool.run(threads ? SPEAK_THREADS : SPEAK, { words, voice: id, language, text }, options),
                signal,
              ),
            );
          },
        },
        progress,
      );
      return channel.port2;
    },
    prepare: async (spoken, signal) => {
      const stop = new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => {
          reject(new Error("cancelled"));
        });
      });
      // The indicator shows the load from the pick: the download, then the start of the voice.
      const voice = catalogVoice(await catalog(), spoken);
      loads.pick(voice);
      await Promise.race([Promise.all(voice.files.map(voiceFile)), stop]);
    },
    cancelLoad: () => {
      loads.cancel();
    },
    onError: (crash, stale) => {
      // A page that aula loads again (RELOAD_MARK) stops its work, and that work fails: those
      // errors are not crashes (#1149). Each other error is. A stale site bundle (#1314) is
      // neither: it goes to the reload screen, and no error of the stopped work follows it to
      // the error screen.
      const reloading = (): boolean => platform.document.documentElement.hasAttribute(RELOAD_MARK);
      platform.addEventListener("error", (event) => {
        if (reloading()) return;
        // An error event with no Error: a script of another origin, or one that did not load.
        const error: unknown =
          event.error instanceof Error
            ? event.error
            : new ForeignError(event.message, placeStack(event.filename, event.lineno, event.colno));
        if (error instanceof StaleBundleError) stale();
        else crash(crashOf(error, placeText(event.filename, event.lineno, event.colno)));
      });
      platform.addEventListener("unhandledrejection", (event) => {
        if (reloading()) return;
        if (event.reason instanceof StaleBundleError) stale();
        else crash(crashOf(event.reason, null));
      });
    },
    reload: () => {
      platform.location.reload();
    },
    browser: platform.navigator.userAgent,
    copy: async (text) => {
      const clipboard = platform.navigator.clipboard;
      if (!clipboard)
        throw new Error("the page has no clipboard (it is not a secure context): the report is in the block");
      await clipboard.writeText(text);
    },
    splash,
  });
  // The engine compiles at once, off the main thread (the browser compiles a wasm module on its
  // own threads): the first worker that asks for it waits less. The page never runs the engine.
  void getEngineModulesMemoized(capabilities);
  return pageApp(capabilities, files);
}
