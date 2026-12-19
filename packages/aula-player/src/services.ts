// The entry of the page: it makes the bag of the page one time, with only I/O, from the globals
// that the entry file passes in (`window`) and what its entry gives (`PageEntry`: the files of the
// site, the workers, the store of the settings; src/capabilities.ts). The page of a site
// (src/main.ts) and the card (src/main-card.ts) are two entries of the one app. Every
// other value of the page is a function of the bag: the worker pool (src/pool/page-pool.ts), the
// narrator on it (src/narrator/page-narrator.ts), the build, the stills and the slides (app.ts).
// What the page's data and the browser say of the site (`Site`) is data: the app takes it as a
// parameter. `createApp` is the whole app.

import { Capabilities } from "@beff/diy";
import { type FileUrl, getEngineModulesMemoized, memoryStorage, once } from "aula-engine";

import { type App, pageApp } from "./app.ts";
import { keepAsset } from "./asset-cache.ts";
import type { FilesModule, PageCapabilities, PageIo } from "./capabilities.ts";
import { crashOf, ForeignError, placeStack, placeText } from "./crash.ts";
import { RELOAD_MARK } from "./isolation/register.ts";
import { namedByUrl, readWithProgress } from "./narrator/download.ts";
import { getPageNarratorMemoized } from "./narrator/page-narrator.ts";
import { pageData, readSite } from "./page-data.ts";
import { compileWasm } from "./pool/phonon-wasm.ts";
import type { SettingStore } from "./settings.ts";
import { StaleListError } from "./site-bundle.ts";
import { getSplashMemoized } from "./splash/splash.ts";
import { screenWake } from "./wake.ts";
import { webAudio } from "./webaudio.ts";
// oxlint-disable-next-line import/default -- Vite gives the URL of the bundled module of the worklet
import playerWorklet from "./player-worklet.ts?worker&url";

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
  addEventListener: Window["addEventListener"];
  location: { reload(): void };
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(id: number): void;
  performance: { now(): number };
  /** The time of the wall clock. */
  Date: { now(): number };
  /** The network. */
  fetch(
    url: string,
    init?: { readonly headers?: Record<string, string> | null | undefined } | null | undefined,
  ): Promise<Response>;
  /** SubtleCrypto (src/asset-cache.ts): undefined when the page is not a secure context. */
  crypto: { readonly subtle?: SubtleCrypto | null | undefined };
  /** The URLs of the pictures of the stills of an article (#1265). */
  URL: { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void };
}

declare global {
  interface Window {
    aulaVoice?: (() => Promise<Response>) | null | undefined;
  }
}

/** What an entry file gives the app besides the platform: the parts of the page that differ
 * between the page of a site (src/main.ts) and the card (src/main-card.ts). */
export interface PageEntry {
  /** The files of the site. */
  files: FilesModule;
  /** The URL of a worker of the pool: the entry chunk `assets/<id>/pool-worker.js` (vite.ts),
   * beside the entry file's chunk. This file's code is in a shared chunk in `assets/`, so the
   * entry file gives the URL. */
  worker: URL;
  /** Starts the worker at `url` (a module worker), named `name` in the browser's tools. */
  startWorker(url: URL, name: string): Worker;
  /** The store of the player's settings (src/settings.ts, #1024). An error of the storage goes
   * up. */
  settings: SettingStore;
  /** The page's Cache Storage (src/asset-cache.ts): null when the page keeps no file there (it is
   * not a secure context, or it is a card: the HTTP cache only). */
  caches: CacheStorage | null | undefined;
  /** The request for aula-voice's weight file: the inline script in the page's head
   * (`voiceScript` of `early.ts`, written by `vite.ts`) starts it on the first call, or at the
   * first byte of the HTML on a page that plays a video. Each call gives the same request. Null on
   * a page that downloads no voice (the card plays the cues of its build). */
  weights: (() => Promise<Response>) | null | undefined;
  /** Whether the page is cross-origin isolated (src/isolation/): only then can a narrator use
   * WebAssembly threads (`SharedArrayBuffer`), and the page shares bytes with its workers. */
  isolated: boolean;
}

/** Makes the app on `platform`, with what the entry gives (`entry`). It reads no URL: `start` of
 * the app takes the router. */
export async function createApp(platform: Platform, entry: PageEntry): Promise<App> {
  const { AudioContext, AudioWorkletNode } = platform;
  // The page's data resolves now, against the site root: a relative URL of the weights (`aula
  // web`, `aula site --copy-assets`) is from the root of the site. A click on a video puts the URL
  // of the video in the history, and a page with no `<base>` (the list) then has the video's URL
  // as its base.
  const data = pageData(platform.document);
  // The values of the page: they live as long as the page.
  const runStorage = memoryStorage();
  const cache = { caches: entry.caches, subtle: platform.crypto.subtle };
  /** The download of the file of aula's packages at `url`, which succeeded. */
  const fetched = async (url: FileUrl): Promise<Response> => {
    const response = await platform.fetch(url.href);
    if (!response.ok) throw new Error(`${url.href}: HTTP ${String(response.status)}`);
    return response;
  };
  /** The weight file (34 MB): on a page that plays a video, it downloads from the first byte of
   * the HTML, in parallel with the engine. The page reads that request here (and starts it on
   * another page), checks the SHA-256 of the bytes, keeps them in its Cache Storage
   * (src/asset-cache.ts), and gives them to the workers of the cues. The splash shows the
   * download. The weights of the language of the repository: the page's data has their URL, their
   * length and their SHA-256. */
  const pageWeights = data.weights;
  const readWeights = async (request: () => Promise<Response>): Promise<Uint8Array<ArrayBuffer>> => {
    const { url } = pageWeights;
    const splash = getSplashMemoized(capabilities);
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
    const checked = await keepAsset(cache, url, bytes, pageWeights.sha256);
    if (checked._tag === "Left") throw new Error(checked.left);
    splash.voice("downloaded", bytes.length, bytes.length);
    return bytes;
  };
  /** The page's weight file, read one time in the run with `request`. */
  const getPageWeightsMemoized = (request: () => Promise<Response>): Promise<Uint8Array<ArrayBuffer>> =>
    once(capabilities, "voice-weights", () => readWeights(request));
  const capabilities: PageCapabilities = Capabilities.create<PageIo>({
    runStorage,
    http: (url, init) => platform.fetch(url, init),
    log: {
      out: (line) => {
        console.info(line);
      },
      write: (text) => {
        console.info(text);
      },
      err: (line) => {
        console.warn(line);
      },
    },
    assets: {
      packaged: async (url) => new Uint8Array(await (await fetched(url)).arrayBuffer()),
      wasm: (url) => compileWasm(url.href, (at) => platform.fetch(at)),
      // The page reads only aula-voice's weight file: a worker asks for the other hosted files. A
      // page with no request for it (the card) downloads no voice.
      hosted: async (file) => {
        if (file.sha256 !== pageWeights.sha256)
          return { _tag: "Left" as const, left: `the page reads no hosted file (${file.name}): a worker asks for it` };
        const request = entry.weights;
        if (request == null)
          return {
            _tag: "Left" as const,
            left: `the page downloads no voice (${file.name}): it plays the cues of its build`,
          };
        return { _tag: "Right" as const, right: await getPageWeightsMemoized(request) };
      },
      cache,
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
    document: platform.document,
    files: entry.files,
    settings: entry.settings,
    audio: webAudio(
      (options) => new AudioContext(options),
      () => platform.performance.now(),
      { url: playerWorklet, node: (context, name, options) => new AudioWorkletNode(context, name, options) },
    ),
    thread: {
      start: (name) => entry.startWorker(entry.worker, name),
      folder: new URL("./", entry.worker).href,
      cores: platform.navigator.hardwareConcurrency,
      memory: platform.navigator.deviceMemory,
    },
    // The first cue comes after the build's first project load (and the engine's): so the workers
    // of the cues start then, and the engine's first load has the network and the CPU.
    narrator: {
      speak: (...cue) => getPageNarratorMemoized(capabilities).speak(...cue),
    },
    page: {
      frame: (callback) => {
        platform.requestAnimationFrame(callback);
      },
      holdWake: screenWake(platform),
      copy: async (text) => {
        const clipboard = platform.navigator.clipboard;
        if (!clipboard)
          throw new Error("the page has no clipboard (it is not a secure context): the report is in the block");
        await clipboard.writeText(text);
      },
      reload: () => {
        platform.location.reload();
      },
      onError: (crash, stale) => {
        // A page that aula loads again (RELOAD_MARK) stops its work, and that work fails: those
        // errors are not crashes (#1149). Each other error is. A stale site list (#1314) is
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
          if (error instanceof StaleListError) stale();
          else crash(crashOf(error, placeText(event.filename, event.lineno, event.colno)));
        });
        platform.addEventListener("unhandledrejection", (event) => {
          if (reloading()) return;
          if (event.reason instanceof StaleListError) stale();
          else crash(crashOf(event.reason, null));
        });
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
      channel: () => new MessageChannel(),
      userAgent: platform.navigator.userAgent,
      isolated: entry.isolated,
    },
  });
  // The engine compiles at once, off the main thread (the browser compiles a wasm module on its
  // own threads): the first worker that asks for it waits less. The page never runs the engine and
  // calls no video code: each pool worker opens its run (pool/pool-worker-main.ts).
  void getEngineModulesMemoized(capabilities);
  return pageApp(capabilities, readSite(capabilities));
}
