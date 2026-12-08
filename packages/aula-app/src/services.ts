// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, and the worker pool of the page (src/pool/, #939). Each worker of the app is on
// the pool: the build (src/build/build-task.ts: the bundles, the engine, the narration, off the
// page's thread) and the frames (src/render/render-task.ts) are tasks with an affinity, each on a
// worker of its own; each cue of the narration is a task (cue-task.ts of @beff/aula-narration) on
// the next free worker. `startApp` is the whole app.

import { compileEngineModules, g2pData } from "@beff/aula-core/run";
import { AULA_VOICE_WEIGHTS, assetUrl } from "@beff/aula-narration";
import { bundleFrames, type VoiceChoice } from "@beff/aula-project";

import { runApp, type Services } from "./app.ts";
import { keepAsset } from "./asset-cache.ts";
import { crashOf, ForeignError, placeStack } from "./crash.ts";
import type { FilesModule } from "./capabilities.ts";
import { pageHosts } from "./hosts.ts";
import type { Router } from "./route.ts";
import { readWithProgress } from "./narrator/download.ts";
import { serveNarrator } from "./narrator/serve.ts";
import { browserPool, browserSize } from "./pool/pool-browser.ts";
import { browserTask } from "./pool/tasks.ts";
import { renderClient } from "./render/client.ts";
import { screenWake } from "./wake.ts";
import { webAudio } from "./webaudio.ts";
// oxlint-disable-next-line import/default -- Vite gives the URL of the bundled module of the worklet
import playerWorklet from "./player-worklet.ts?worker&url";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  /** `wakeLock` is undefined in a browser with no Screen Wake Lock API. `hardwareConcurrency`
   * sets the size of the worker pool. */
  navigator: { readonly wakeLock?: WakeLock; readonly hardwareConcurrency?: number; readonly deviceMemory?: number };
  requestAnimationFrame(callback: (time: number) => void): number;
  AudioContext: new (options?: AudioContextOptions) => AudioContext;
  AudioWorkletNode: new (
    context: BaseAudioContext,
    name: string,
    options?: AudioWorkletNodeOptions,
  ) => AudioWorkletNode;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  addEventListener: Window["addEventListener"];
  location: { reload(): void };
  setTimeout(run: () => void, ms: number): number;
  performance: { now(): number };
  /** Whether the page is cross-origin isolated (src/isolation/): only then can a narrator use
   * WebAssembly threads (`SharedArrayBuffer`). */
  crossOriginIsolated: boolean;
  /** The request for aula-voice's weight file, which the inline script in the page's head started
   * at the first byte of the HTML (`voiceScript`, src/narrator/early.ts, written by vite.ts). */
  aulaVoice?: Promise<Response>;
  /** The page's Cache Storage and SubtleCrypto (src/asset-cache.ts): undefined when the page is
   * not a secure context. */
  caches?: CacheStorage;
  crypto: { readonly subtle?: SubtleCrypto };
}

declare global {
  interface Window {
    aulaVoice?: Promise<Response>;
  }
}

/** The frames of an error of the page. The page runs no bundle of the workspace: the build
 * worker maps the frames of its own errors. */
const frames = bundleFrames((file, line, column) => ({ file, line, column }));

const SPEAK = browserTask("cue", "speak");
const TIME = browserTask("cue", "time");
/** The voice setting of the page: "Use recommended", with aula-voice the one voice it runs. */
const AULA_VOICE_ONLY: VoiceChoice = { forced: null, runnable: ["aula-voice"] };
const OPEN_BUILD = browserTask("build", "open");
const RENDER = browserTask("render", "take");

/** The name of each worker of the pool (in the browser's tools). */
const POOL_WORKER = "aula-pool";

/** Starts the app on `platform`, with the entry's files module. `worker` is the URL of a worker of
 * the pool: the entry chunk `assets/<id>/pool-worker.js` (vite.ts), beside the entry file's chunk.
 * This file's code is in a shared chunk in `assets/`, so the entry file gives the URL. `router`,
 * when the build has one, gives each video a URL (the site build, route.ts). */
export function startApp(platform: Platform, files: FilesModule, worker: URL, router?: Router): void {
  const { AudioContext, AudioWorkletNode } = platform;
  const isolated = platform.crossOriginIsolated;
  /** The weight file of the narrator, once the page has its download. */
  const voice = Promise.withResolvers<Uint8Array<ArrayBuffer>>();
  const pool = browserPool({
    worker: () => new platform.Worker(worker, { type: "module", name: POOL_WORKER }),
    size: browserSize(platform.navigator.hardwareConcurrency, platform.navigator.deviceMemory),
    // A worker asks for them on its first use: the page compiles the engine one time, and reads
    // the G2P data and the weight file one time. A page that is cross-origin isolated shares the bytes with each
    // worker (a SharedArrayBuffer); another page posts a copy to each worker that asks.
    shared: {
      engine: compileEngineModules,
      g2p: () => g2pData(isolated),
      weights: async () => {
        const bytes = await voice.promise;
        if (!isolated) return bytes.buffer;
        const shared = new Uint8Array(new SharedArrayBuffer(bytes.byteLength));
        shared.set(bytes);
        return shared.buffer;
      },
    },
    // A worker that stopped with an error stops the app: the error goes to the page's handler.
    crashed: (message, stack) => {
      throw new ForeignError(message, stack);
    },
    log: (line) => {
      console.warn(`aula: ${line}`);
    },
  });
  const services: Services = {
    document: platform.document,
    isolated: platform.crossOriginIsolated,
    frame: (callback) => platform.requestAnimationFrame(callback),
    audio: webAudio(
      (options) => new AudioContext(options),
      () => platform.performance.now(),
      { url: playerWorklet, node: (context, name, options) => new AudioWorkletNode(context, name, options) },
    ),
    wake: screenWake(platform),
    build: (narrator) => {
      const channel = new MessageChannel();
      // The build lives in its worker: the task only starts it. An error goes up.
      void pool.run(
        OPEN_BUILD,
        // The page runs only aula-voice (#934 adds the other voices to the player).
        {
          port: channel.port1,
          narrator,
          folder: new URL("./", worker).href,
          music: pageHosts(platform.document).music,
          voices: AULA_VOICE_ONLY,
        },
        { affinity: "build" },
      );
      return channel.port2;
    },
    renderer: () => renderClient((message) => pool.run(RENDER, message, { affinity: "render" })),
    // The weight file (34 MB) downloads from the first byte of the HTML, in parallel with esbuild
    // and the engine: the page reads that request here, checks the SHA-256 of the bytes, keeps
    // them in its Cache Storage (src/asset-cache.ts), and gives them to the workers of the cues.
    weights: async (progress) => {
      const request = platform.aulaVoice;
      if (!request) throw new Error("the page has no request for aula-voice's weight file");
      const url = assetUrl(pageHosts(platform.document).voice, AULA_VOICE_WEIGHTS);
      const response = await request;
      if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
      const bytes = await readWithProgress(response, AULA_VOICE_WEIGHTS.bytes, progress, () =>
        platform.performance.now(),
      );
      const store = { caches: platform.caches, subtle: platform.crypto.subtle };
      const checked = await keepAsset(store, url, bytes, AULA_VOICE_WEIGHTS.sha256);
      if (checked._tag === "Left") throw new Error(checked.left);
      return bytes;
    },
    // The first cue comes after the build's first project load (and `loadEngine`): so the workers
    // of the cues start then, and the engine's first load has the network and the CPU.
    narrator: (weights, progress) => {
      void weights.then(voice.resolve);
      const channel = new MessageChannel();
      serveNarrator(
        channel.port1,
        {
          speak: (words, spoken) => pool.run(SPEAK, { words, voice: spoken }),
          time: (words, spoken) => pool.run(TIME, { words, voice: spoken }),
        },
        progress,
      );
      return channel.port2;
    },
    stop: () => {
      void pool.close();
    },
    onError: (crash) => {
      platform.addEventListener("error", (event) => {
        // An error event with no Error: a script of another origin, or one that did not load.
        const error: unknown =
          event.error instanceof Error
            ? event.error
            : new ForeignError(event.message, placeStack(event.filename, event.lineno, event.colno));
        crash(crashOf(error, frames));
      });
      platform.addEventListener("unhandledrejection", (event) => {
        crash(crashOf(event.reason, frames));
      });
    },
    reload: () => {
      platform.location.reload();
    },
  };
  runApp(services, files, router);
}
