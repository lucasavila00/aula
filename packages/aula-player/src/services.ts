// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, and the worker pool of the page (src/pool/, #939). Each worker of the app is on
// the pool: the build (src/build/build-task.ts: the bundles, the engine, the narration, off the
// page's thread) and the frames (src/render/render-task.ts) are tasks with an affinity, each on a
// worker of its own; each cue of the narration is a task (cue-task.ts of aula-voice) on
// the next free worker. `startApp` is the whole app.
//
// The voices (#934): a page that is not cross-origin isolated after its one isolation reload
// shows the error screen and plays nothing (#1315); there is no fallback voice. The page downloads
// the files of a Phonon voice when a worker asks for them (its first
// cue), keeps them in Cache Storage, and shares them with the workers. The first cue of a Phonon
// voice runs on a worker of its own with Phonon's thread build (`cue-threads`), so its first
// sentence plays sooner; the other cues run on the pool with the one-thread build.

import { G2P_FILES, Lazy, readG2pFile } from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import type { Voice } from "@beff/aula";
import { aulaVoiceOf, assetUrl, hasTagger, TAGGER_FILES, voiceHostOf, VOICES } from "aula-voice";
import type { RunOptions } from "aula-project";

import { runApp, type Services } from "./app.ts";
import { keepAsset } from "./asset-cache.ts";
import { CrashError, crashOf, ForeignError, placeStack, placeText } from "./crash.ts";
import { StaleBundleError } from "./site-bundle.ts";
import type { FilesModule } from "./capabilities.ts";
import { pageHosts } from "./hosts.ts";
import { ISOLATION_FAIL_MARK, RELOAD_MARK } from "./isolation/register.ts";
import type { Router } from "./route.ts";
import type { Shell } from "./shell.ts";
import { namedByUrl, phononFiles, readWithProgress } from "./narrator/download.ts";
import { serveNarrator } from "./narrator/serve.ts";
import { type SettingStore, siteStore } from "./settings.ts";
import { voiceLoads } from "./narrator/voice-load.ts";
import { browserPool, browserSize, phononWorkers } from "./pool/pool-browser.ts";
import { browserTask } from "./pool/tasks.ts";
import { g2pFileName, hostedFileName } from "./pool/voice-files.ts";
import { compileWasm, PHONON_WASM } from "./pool/phonon-wasm.ts";
import { renderClient } from "./render/client.ts";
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
  performance: { now(): number };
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
const RENDER = browserTask("render", "take");
const STILLS = browserTask("render", "stills");
const THUMBNAIL = browserTask("render", "thumbnail");
const SLIDE = browserTask("render", "slide");
const SLIDE_PORT = browserTask("render", "slidePort");
const SCENE_PORT = browserTask("render", "scenePort");

/** The name of each worker of the pool (in the browser's tools). */
const POOL_WORKER = "aula-pool";

/** Starts the app on `platform`, with the entry's files module. `worker` is the URL of a worker of
 * the pool: the entry chunk `assets/<id>/pool-worker.js` (vite.ts), beside the entry file's chunk.
 * This file's code is in a shared chunk in `assets/`, so the entry file gives the URL. `router`
 * gives the place of the URL (route.ts). It gives the React part of the page its `Shell`. */
export function startApp(platform: Platform, files: FilesModule, worker: URL, router: Router): Shell {
  const { AudioContext, AudioWorkletNode } = platform;
  const isolated = platform.crossOriginIsolated;
  // The hosts resolve now, against the site root: a relative host (`aula web`, `aula site
  // --copy-assets`) is at the root of the site. A click on a video puts the URL of the video in the
  // history, and a page with no `<base>` (the list) then has the video's URL as its base.
  const hosts = pageHosts(platform.document);
  // The lazies of the page: they live as long as the page.
  const lazies = Lazy.scope();
  // The compiled core modules of the engine, for the workers. The page never runs the engine.
  const getEngineModules = lazies.async(() => compileEngine((url) => platform.fetch(url.href)));
  // The engine compiles at once, off the main thread (the browser compiles a wasm module on its
  // own threads): the first worker that asks for it waits less.
  void getEngineModules();
  /** The getter of the weight file, which the app gives with the narrator. It is a handoff, not a
   * cache: the app's lazy keeps the bytes, and the pool's `weights` share reads them once. */
  const voice = Promise.withResolvers<() => Promise<Uint8Array<ArrayBuffer>>>();
  /** The render worker's end of the port between the build and render workers (#1324), until
   * the slide port task takes it: the build worker's end goes with `open`. The page holds the
   * port one moment, between making the channel and giving each end away, and carries no
   * chapter bytes itself. */
  let slidePortToRender: MessagePort | null | undefined = null;
  const store = { caches: platform.caches, subtle: platform.crypto.subtle };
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
  /** The files of the Phonon voices, from the host of the Phonon files (src/hosts.ts). */
  const voiceFile = phononFiles({
    host: hosts.phonon,
    store,
    fetch: (url) => platform.fetch(url),
    now: () => platform.performance.now(),
    progress: (file, received) => {
      loads.progress(file, received);
    },
    share,
  });
  /** The weights and the labels of the tagger of the page's language, by their shared name, from
   * its host: a worker asks for them when its engine first needs the tags of the language. A page
   * of another language (en) has no tagger host and no tagger files. */
  const taggerHost = hosts.tagger;
  const pageLanguage = hosts.language;
  const taggerFile =
    taggerHost == null
      ? null
      : phononFiles({
          host: taggerHost,
          store,
          fetch: (url) => platform.fetch(url),
          now: () => platform.performance.now(),
          progress: () => {},
          share,
        });
  const taggerFiles =
    taggerFile == null || !hasTagger(pageLanguage)
      ? {}
      : Object.fromEntries(
          [TAGGER_FILES[pageLanguage].weights, TAGGER_FILES[pageLanguage].labels].map((file) => [
            hostedFileName(file),
            () => taggerFile(file),
          ]),
        );
  /** The files of each voice that is not aula-voice, by their shared name. */
  const voiceFiles = Object.fromEntries(
    Object.values(VOICES).flatMap((entry) =>
      entry.provider === "aula" ? [] : entry.files.map((file) => [hostedFileName(file), () => voiceFile(file)]),
    ),
  );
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
      engine: getEngineModules,
      // Each G2P data file, read when a worker first needs it.
      ...Object.fromEntries(G2P_FILES.map((name) => [g2pFileName(name), async () => share(await readG2pFile(name))])),
      weights: async () => share(await (await voice.promise)()),
      // Each build of Phonon's runtime, compiled one time for all the Phonon workers.
      [PHONON_WASM.one]: () => compileWasm(phononOneThread, (url) => platform.fetch(url)),
      [PHONON_WASM.threads]: () => compileWasm(phononThreads, (url) => platform.fetch(url)),
      ...voiceFiles,
      ...taggerFiles,
    },
    // A worker that stopped with an error stops the app: the error goes to the page's handler.
    crashed: (crash) => {
      throw new CrashError(crash);
    },
    log: (line) => {
      console.warn(`aula: ${line}`);
    },
  });
  /** Gives the render worker its end of the build-to-render port (#1324), one time: the
   * `slidePort` task installs its listener on the render affinity worker, the same worker
   * every slide task runs on, and messages the build worker sent before then wait in the
   * port itself. */
  const installSlidePort = (): void => {
    const port = slidePortToRender;
    if (port == null) return;
    slidePortToRender = null;
    void pool.run(SLIDE_PORT, { port }, { affinity: "render" });
  };
  const services: Services = {
    document: platform.document,
    // The language of the root, from the page's hosts element (#1459), as plain data: it picks
    // the text of the whole app (uiStrings of aula-video resolves it, with fallback).
    language: hosts.language,
    // The voices that a site of `aula site --copy-assets` bundles (#1560): the dialog of the
    // voices lists only these. Absent: every voice.
    voices: hosts.voices,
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
    wake: screenWake(platform),
    build: (narrator, voices) => {
      const channel = new MessageChannel();
      // The slides' port between the build and render workers (#1324): one end goes to the
      // build worker with `open`, the other to the render worker on the first slide task
      // (`installSlidePort`); the page sends neither end any chapter bytes.
      const slidesChannel = new MessageChannel();
      slidePortToRender = slidesChannel.port2;
      // The build lives in its worker: the task only starts it. An error goes up.
      void pool.run(
        OPEN_BUILD,
        {
          port: channel.port1,
          slidePort: slidesChannel.port1,
          narrator,
          folder: new URL("./", worker).href,
          music: hosts.music,
          voices,
          workers,
        },
        { affinity: "build" },
      );
      return channel.port2;
    },
    // The player's scene bytes go on a port of their own (render/protocol.ts `RenderScene`):
    // its task, the first of the render worker, gives the worker its end.
    renderer: () => {
      const scenes = new MessageChannel();
      void pool.run(SCENE_PORT, { port: scenes.port2 }, { affinity: "render" });
      return renderClient(
        (message) => pool.run(RENDER, message, { affinity: "render" }),
        (scene) => {
          scenes.port1.postMessage(scene, [scene.scene.buffer]);
        },
      );
    },
    // The stills of an article (#1265): on the worker of the render task, with its sampler.
    paintStills: (scene, frames) => pool.run(STILLS, { scene, frames }, { affinity: "render" }),
    // A thumbnail (ADR 16): on the same worker, a bitmap that moves to the page.
    paintThumbnail: (scene) => pool.run(THUMBNAIL, { scene }, { affinity: "render" }),
    // A slide frame, live (#1262): on the same worker, with the same sampler module. The
    // first slide task also gives that worker its end of the build-to-render port (#1324),
    // queued before this task on the same affinity worker.
    slidePaint: (message) => {
      installSlidePort();
      return pool.run(SLIDE, message, { affinity: "render" });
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
    // The weight file (34 MB): on a page that plays a video, it downloads from the first byte of
    // the HTML, in parallel with the engine. The page reads that request here (and starts it on
    // another page), checks the SHA-256 of the bytes, keeps them in its Cache Storage
    // (src/asset-cache.ts), and gives them to the workers of the cues.
    weights: async (progress) => {
      const request = platform.aulaVoice;
      if (!request) throw new Error("the page has no request for aula-voice's weight file");
      // The weights of the language of the root (#1429): the page's hosts element names it, and
      // the narration tables give its file (`aulaVoiceOf`) and its host (`voiceHostOf`).
      const weights = aulaVoiceOf(hosts.language).file;
      const url = assetUrl(voiceHostOf(hosts, hosts.language), weights);
      // One try, with no retry (#1530): a failure is the error screen, with the URL of the file.
      const response = await namedByUrl(url, request());
      if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
      const bytes = await namedByUrl(
        url,
        readWithProgress(response, weights.bytes, progress, () => platform.performance.now(), 100),
      );
      const checked = await keepAsset(store, url, bytes, weights.sha256);
      if (checked._tag === "Left") throw new Error(checked.left);
      return bytes;
    },
    // The first cue comes after the build's first project load (and the engine's): so the workers
    // of the cues start then, and the engine's first load has the network and the CPU.
    narrator: (weights, progress, loading) => {
      voice.resolve(weights);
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
        if (VOICES[spoken].provider === "aula") return task({ signal }, false);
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
          speak: (words, spoken, language, text, signal) =>
            cue(spoken, () =>
              run(
                spoken,
                (options, threads) =>
                  pool.run(threads ? SPEAK_THREADS : SPEAK, { words, voice: spoken, language, text }, options),
                signal,
              ),
            ),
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
      loads.pick(spoken);
      await Promise.race([Promise.all(VOICES[spoken].files.map(voiceFile)), stop]);
    },
    cancelLoad: () => {
      loads.cancel();
    },
    stop: () => {
      void pool.close();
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
  };
  return runApp(services, files, router);
}
