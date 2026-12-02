// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, the build worker (src/build/build-worker.ts: the bundles, the engine, the
// narration and the stored speech, off the page's thread) and the narrator setting
// (src/narrator/: the narrators that run here, the choice kept in `localStorage`). `startApp` is
// the whole app.

import { bundleFrames } from "@beff/aula-project";

import { runApp, type Services } from "./app.ts";
import type { BuildWorker } from "./build/client.ts";
import { crashOf, ForeignError, placeStack } from "./crash.ts";
import type { FilesModule } from "./capabilities.ts";
import { narratorChoice } from "./narrator/choice.ts";
import { narratorsOf } from "./narrator/options.ts";
import { webAudio } from "./webaudio.ts";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  requestAnimationFrame(callback: () => void): number;
  AudioContext: new () => AudioContext;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  navigator: Navigator;
  localStorage: Storage;
  addEventListener: Window["addEventListener"];
  location: { reload(): void };
  setTimeout(run: () => void, ms: number): number;
}

/** The build worker: the entry chunk `assets/build-worker.js` beside this file's chunk
 * (vite.ts). */
const BUILD_WORKER = new URL(/* @vite-ignore */ "./build-worker.js", import.meta.url);

/** The frames of an error of the page. The page runs no bundle of the workspace: the build
 * worker maps the frames of its own errors. */
const frames = bundleFrames((file, line, column) => ({ file, line, column }));

/** What differs between the builds, apart from the files module. */
interface AppBuild {
  /** True in the build of `aula web`: the page's server has the narration API (`POST /speak`). */
  server: boolean;
}

/** The key of the chosen narrator in the browser's `localStorage`. */
const CHOICE = "aula-narrator";

/** Starts the app on `platform`, with the build and the entry's files module. */
export function startApp(platform: Platform, build: AppBuild, files: FilesModule): void {
  const { AudioContext } = platform;
  const services: Services = {
    document: platform.document,
    frame: (callback) => platform.requestAnimationFrame(callback),
    audio: webAudio(() => new AudioContext()),
    build: (): BuildWorker => new platform.Worker(BUILD_WORKER, { type: "module", name: "build" }),
    pause: () =>
      new Promise((resolve) => {
        platform.setTimeout(resolve, 0);
      }),
    narrator: (link) =>
      narratorChoice(
        narratorsOf(build.server),
        { server: build.server, Worker: platform.Worker, navigator: platform.navigator },
        {
          get: () => platform.localStorage.getItem(CHOICE),
          set: (key) => {
            platform.localStorage.setItem(CHOICE, key);
          },
        },
        link,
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
  runApp(services, files);
}
