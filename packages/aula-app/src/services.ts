// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, the narrator setting (src/narrator/: the narrators that run here, the
// choice kept in `localStorage`), esbuild-wasm and Blob-URL modules for the workspace's code, OPFS for narrated
// cues. `startApp` is the whole app.

import * as esbuild from "esbuild-wasm";
import esbuildWasm from "esbuild-wasm/esbuild.wasm?url";

import { runApp, type Services } from "./app.ts";
import { SOURCE_PREFIX } from "@beff/aula-bundle";
import { loadProjects, type ModulesLike, workspaceHost } from "@beff/aula-project";
import { frames, registerSourceMap } from "./build/frames.ts";
import { crashOf, ForeignError, placeStack } from "./crash.ts";
import { opfsStore } from "./build/store.ts";
import type { FilesModule } from "./capabilities.ts";
import { narratorChoice } from "./narrator/choice.ts";
import { narratorsOf } from "./narrator/options.ts";
import { webAudio } from "./webaudio.ts";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  requestAnimationFrame(callback: () => void): number;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  AudioContext: new () => AudioContext;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  navigator: Navigator;
  localStorage: Storage;
  crypto: Crypto;
  addEventListener: Window["addEventListener"];
  location: { reload(): void };
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

/** The packages that the page provides: the engine and the framework package, the entry chunks
 * `assets/aula.js` and `assets/aula-method.js` beside this file's chunk. The workspace's bundles
 * import them by these URLs, so they share the page's engine. */
const PLAYER = {
  "@beff/aula": new URL(/* @vite-ignore */ "./aula.js", import.meta.url).href,
  "@beff/aula-method": new URL(/* @vite-ignore */ "./aula-method.js", import.meta.url).href,
};

/** Bundles as modules: a Blob URL each, its frames mapped through its source map. */
const modules: ModulesLike = {
  load: async ({ code, map }) => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    registerSourceMap(url, map, SOURCE_PREFIX);
    return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
  },
};

let ready: Promise<void> | null = null;
const esbuildReady = async (): Promise<typeof esbuild> => {
  ready ??= esbuild.initialize({ wasmURL: esbuildWasm });
  await ready;
  return esbuild;
};

/** The OPFS folder of the narrated cues. */
async function cueFolder(storage: StorageManager): Promise<FileSystemDirectoryHandle> {
  const root = await storage.getDirectory();
  return root.getDirectoryHandle("narrated-cues", { create: true });
}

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
  let cues: Promise<FileSystemDirectoryHandle> | null = null;
  const digest = async (text: string): Promise<string> => {
    const hash = await platform.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const services: Services = {
    document: platform.document,
    frame: (callback) => platform.requestAnimationFrame(callback),
    audio: webAudio(() => new AudioContext()),
    narrator: narratorChoice(
      narratorsOf(build.server),
      {
        server: build.server,
        fetch: (url, init) => platform.fetch(url, init),
        Worker: platform.Worker,
        navigator: platform.navigator,
      },
      {
        get: () => platform.localStorage.getItem(CHOICE),
        set: (key) => {
          platform.localStorage.setItem(CHOICE, key);
        },
      },
      {
        after: (ms, run) => {
          const id = platform.setTimeout(run, ms);
          return () => {
            platform.clearTimeout(id);
          };
        },
      },
    ),
    projects: async (workspace) =>
      loadProjects(workspace, workspaceHost(frames), modules, await esbuildReady(), PLAYER),
    store: opfsStore(() => (cues ??= cueFolder(platform.navigator.storage)), digest),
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
