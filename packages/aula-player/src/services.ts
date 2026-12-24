// The entry of the page: it makes the bag of the page one time, with only I/O, from the globals
// that the entry file passes in (`window`) and what its entry gives (`PageEntry`: the files of the
// site, the workers, the store of the settings; src/capabilities.ts). The player full (the page
// of a site, src/main.ts) and the player lite (the page of the card of aula-cloud,
// src/main-lite.ts) are two entries of the one app (`PlayerPage`). Every
// other value of the page is a function of the bag: the worker pool (src/pool/page-pool.ts), the
// narrator on it (src/narrator/page-narrator.ts), the build, the stills and the slides (app.ts).
// What the page's data and the browser say of the site (`Site`) is data: the app takes it as a
// parameter. `createApp` is the whole app.

import { Capabilities } from "@beff/diy";
import { getEngineModulesMemoized, memoryStorage, once, settled } from "aula-engine";
import { crashOf, ForeignError, placeStack, placeText } from "aula-ui/crash";

import { type App, pageApp } from "./app.ts";
import type { FilesModule, PageCapabilities, PageIo } from "./capabilities.ts";
import { RELOAD_MARK } from "./isolation/register.ts";
import { getPageNarratorMemoized } from "./narrator/page-narrator.ts";
import { pageData, readSite } from "./page-data.ts";
import type { PageData } from "aula-engine/site";
import type { Card, WebApp } from "./frame-host.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import { fetchPlayerFile } from "./player-file.ts";
import { compileWasm } from "./pool/phonon-wasm.ts";
import type { SettingStore } from "./settings.ts";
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
    init?:
      | {
          readonly headers?: Record<string, string> | null | undefined;
          readonly cache?: RequestCache | null | undefined;
        }
      | null
      | undefined,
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

/** The read of aula-voice's weight file `file` (`readWeights` of src/narrator/weights.ts), with
 * the bag of the page. */
type ReadWeights = (capabilities: PageCapabilities, file: PageData["weights"]) => Promise<Uint8Array<ArrayBuffer>>;

/** What an entry file gives the app besides the platform: the parts of the page that differ
 * between the player full (src/main.ts) and the player lite (src/main-lite.ts). Only the player
 * full reads aula-voice's weight file: its `weights` imports src/narrator/weights.ts on its first
 * call, so the player lite has no copy of that code. */
export type PageEntry = EntryParts &
  (
    | {
        page: "full";
        weights: ReadWeights;
        /** The web app of aula-cloud around the page: null on a static site. */
        webApp: WebApp | null | undefined;
      }
    | {
        page: "lite";
        /** The card around the page, when it takes a comment. */
        card: Card | null | undefined;
      }
  );

/** The parts of `PageEntry` that both pages give. */
interface EntryParts {
  /** The files of the site. */
  files: FilesModule;
  /** The URL of a worker of the pool: the entry chunk `pool-worker` (vite.ts). */
  worker: URL;
  /** Starts the worker at `url` (a module worker), named `name` in the browser's tools. */
  startWorker(url: URL, name: string): Worker;
  /** The store of the player's settings (src/settings.ts, #1024). An error of the storage goes
   * up. */
  settings: SettingStore;
  /** The page's Cache Storage (src/asset-cache.ts): null when the page keeps no file there (it is
   * not a secure context, or it is the player lite: the HTTP cache only). */
  caches: CacheStorage | null | undefined;
  /** Whether the page is cross-origin isolated (src/isolation/): only then can a narrator use
   * WebAssembly threads (`SharedArrayBuffer`), and the page shares bytes with its workers. */
  isolated: boolean;
  /** The handler of the events of the player (src/player-events.ts) for the host of this page: null
   * when the host has none. */
  events: PlayerEventHandler | null | undefined;
  /** Where the mode of the page comes from (src/page-mode.ts). */
  mode: PageModeSource;
}

/** Makes the app on `platform`, with what the entry gives (`entry`). It reads no URL: `start` of
 * the app takes the router. */
export async function createApp(platform: Platform, entry: PageEntry): Promise<App> {
  const { AudioContext, AudioWorkletNode } = platform;
  // The page's data resolves now, against the site root: a relative URL of the weights (`aula
  // dev`, `aula build --copy-cdn`) is from the root of the site. A click on a video puts the URL
  // of the video in the history, and a page with no `<base>` (the list) then has the video's URL
  // as its base.
  const data = pageData(platform.document);
  // The values of the page: they live as long as the page.
  const runStorage = memoryStorage();
  const cache = { caches: entry.caches, subtle: platform.crypto.subtle };
  /** The weights of the language of the repository: the page's data has their URL, their length
   * and their SHA-256. */
  const pageWeights = data.weights;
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
      packaged: async (url) => {
        const response = await fetchPlayerFile(url.href, (at) => platform.fetch(at));
        return new Uint8Array(await response.arrayBuffer());
      },
      wasm: (url) => compileWasm(url.href, (at) => platform.fetch(at)),
      // The page reads only aula-voice's weight file, one time: a worker asks for the other hosted
      // files. The player lite downloads no voice.
      hosted: async (file) => {
        if (file.sha256 !== pageWeights.sha256)
          return { _tag: "Left" as const, left: `the page reads no hosted file (${file.name}): a worker asks for it` };
        if (entry.page === "lite")
          return {
            _tag: "Left" as const,
            left: `the player lite downloads no voice (${file.name}): it plays the cues of its build`,
          };
        const { weights } = entry;
        return {
          _tag: "Right" as const,
          right: await once(capabilities, "voice-weights", () => weights(capabilities, pageWeights)),
        };
      },
      cache,
    },
    clock: {
      now: () => platform.performance.now(),
      wall: () => platform.Date.now(),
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
      platform.navigator.userAgent,
    ),
    thread: {
      start: (name) => entry.startWorker(entry.worker, name),
      script: entry.worker.href,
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
      events: entry.events,
      webApp: entry.page === "full" ? entry.webApp : null,
      card: entry.page === "lite" ? entry.card : null,
      mode: entry.mode,
      onServer: async (url) => {
        const got = await settled(platform.fetch(url, { cache: "no-store" }));
        return got._tag === "Right" && got.right.ok;
      },
      onError: (crash) => {
        // A page that aula loads again (RELOAD_MARK) stops its work, and that work fails: those
        // errors are not crashes (#1149). Each other error is.
        const reloading = (): boolean => platform.document.documentElement.hasAttribute(RELOAD_MARK);
        platform.addEventListener("error", (event) => {
          if (reloading()) return;
          // An error event with no Error: a script of another origin, or one that did not load.
          const error: unknown =
            event.error instanceof Error
              ? event.error
              : new ForeignError(event.message, placeStack(event.filename, event.lineno, event.colno));
          crash(crashOf(error, placeText(event.filename, event.lineno, event.colno)));
        });
        platform.addEventListener("unhandledrejection", (event) => {
          if (reloading()) return;
          crash(crashOf(event.reason, null));
        });
      },
      blobUrl: async (blob) => {
        const url = platform.URL.createObjectURL(blob);
        const image = platform.document.createElement("img");
        image.src = url;
        await image.decode();
        return url;
      },
      channel: () => new MessageChannel(),
      userAgent: platform.navigator.userAgent,
      isolated: entry.isolated,
      player: entry.page,
    },
  });
  // The engine compiles at once, off the main thread (the browser compiles a wasm module on its
  // own threads): the first worker that asks for it waits less. The page never runs the engine and
  // calls no video code: each pool worker opens its run (pool/pool-worker-main.ts).
  void getEngineModulesMemoized(capabilities);
  return pageApp(capabilities, readSite(capabilities, await entry.files.files()?.host()));
}
