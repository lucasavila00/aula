// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, the build worker (src/build/build-worker.ts: the bundles, the engine, the
// narration, off the page's thread), the render worker (src/render/: the frames) and the aula-voice worker, which narrates for the build
// (src/narrator/). `startApp` is the whole app.

import { AULA_VOICE_WEIGHTS } from "@beff/aula-narration";
import { bundleFrames } from "@beff/aula-project";

import { runApp, type Services } from "./app.ts";
import type { BuildWorker } from "./build/client.ts";
import { crashOf, ForeignError, placeStack } from "./crash.ts";
import type { FilesModule } from "./capabilities.ts";
import type { Router } from "./route.ts";
import { readWithProgress } from "./narrator/download.ts";
import { narratorWorker } from "./narrator/start.ts";
import { screenWake } from "./wake.ts";
import { webAudio } from "./webaudio.ts";
// oxlint-disable-next-line import/default -- Vite gives the URL of the bundled module of the worklet
import playerWorklet from "./player-worklet.ts?worker&url";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  /** `wakeLock` is undefined in a browser with no Screen Wake Lock API. */
  navigator: { readonly wakeLock?: WakeLock };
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
   * at the first byte of the HTML (`VOICE_SCRIPT`, src/splash/markup.ts, written by vite.ts). */
  aulaVoice?: Promise<Response>;
}

declare global {
  interface Window {
    aulaVoice?: Promise<Response>;
  }
}

/** The frames of an error of the page. The page runs no bundle of the workspace: the build
 * worker maps the frames of its own errors. */
const frames = bundleFrames((file, line, column) => ({ file, line, column }));

/** Starts the app on `platform`, with the entry's files module. `worker` is the URL of the build
 * worker: the entry chunk `assets/<id>/build-worker.js` (vite.ts), beside the entry file's chunk.
 * This file's code is in a shared chunk in `assets/`, so the entry file gives the URL. `router`,
 * when the build has one, gives each video a URL (the site build, route.ts). */
export function startApp(platform: Platform, files: FilesModule, worker: URL, router?: Router): void {
  const { AudioContext, AudioWorkletNode, Worker } = platform;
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
    build: (): BuildWorker => new platform.Worker(worker, { type: "module", name: "build" }),
    renderer: () =>
      new Worker(new URL("./render/render-worker.ts", import.meta.url), { type: "module", name: "render" }),
    // The weight file (34 MB) downloads from the first byte of the HTML, in parallel with esbuild
    // and the engine: the page reads that request here and gives the bytes to the narrator worker.
    weights: async (progress) => {
      const request = platform.aulaVoice;
      if (!request) throw new Error("the page has no request for aula-voice's weight file");
      const response = await request;
      if (!response.ok) throw new Error(`${response.url}: HTTP ${String(response.status)}`);
      return readWithProgress(response, AULA_VOICE_WEIGHTS.bytes, progress, () => platform.performance.now());
    },
    // The worker starts once the build worker finishes its first project load (and `loadEngine`),
    // so its duplicate fetch of the engine does not compete with the engine's first load.
    narrator: (weights, progress) =>
      narratorWorker(
        () => new Worker(new URL("./narrator/aula-voice-worker.ts", import.meta.url), { type: "module" }),
        weights,
        progress,
      ),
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
