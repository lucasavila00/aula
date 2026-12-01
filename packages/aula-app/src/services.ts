// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, the narrators (a worker for Kokoro on WebGPU, `fetch` for a narration
// server), esbuild-wasm and Blob-URL modules for the workspace's code, OPFS for narrated
// cues, localStorage for the settings. `startApp` is the whole app.

import * as esbuild from "esbuild-wasm";
import esbuildWasm from "esbuild-wasm/esbuild.wasm?url";

import { runApp, type Services } from "./app.ts";
import { SOURCE_PREFIX } from "@beff/aula-cli/src/bundle.ts";
import { registerSourceMap } from "./build/callsites.ts";
import { opfsStore } from "./build/store.ts";
import { folderIn } from "./handles.ts";
import { loadProjects, type ModulesLike } from "./build/workspace.ts";
import type { FilesModule } from "./capabilities.ts";
import { httpNarrator } from "./narrator/http.ts";
import { workerNarrator } from "./narrator/webgpu.ts";
import type { Settings } from "./settings.ts";
import { webAudio } from "./webaudio.ts";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  requestAnimationFrame(callback: () => void): number;
  setTimeout(callback: () => void, ms: number): number;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  AudioContext: new () => AudioContext;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  localStorage: Storage;
  navigator: Navigator;
  crypto: Crypto;
  addEventListener: Window["addEventListener"];
}

/** The packages that the page provides: the engine and the framework package, the entry chunks
 * `assets/aula.js` and `assets/aula-method.js` beside this file's chunk. The workspace's bundles
 * import them by these URLs, so they share the page's engine. */
const PLAYER = {
  "@beff/aula": new URL(/* @vite-ignore */ "./aula.js", import.meta.url).href,
  "@beff/aula-method": new URL(/* @vite-ignore */ "./aula-method.js", import.meta.url).href,
};

const SETTINGS = "aula.settings";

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

/** The OPFS folder of the narrated cues. The first call removes the folder of the narrated
 * chapters that older versions kept: no code reads it. */
async function cueFolder(storage: StorageManager): Promise<FileSystemDirectoryHandle> {
  const root = await storage.getDirectory();
  if (await folderIn(root, "narrated-chapters")) await root.removeEntry("narrated-chapters", { recursive: true });
  return root.getDirectoryHandle("narrated-cues", { create: true });
}

/** Starts the app on `platform`, with the build's default settings and the entry's files
 * module. */
export function startApp(platform: Platform, defaults: Settings, files: FilesModule): void {
  const { Worker, AudioContext } = platform;
  let cues: Promise<FileSystemDirectoryHandle> | null = null;
  const digest = async (text: string): Promise<string> => {
    const hash = await platform.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const services: Services = {
    document: platform.document,
    frame: (callback) => platform.requestAnimationFrame(callback),
    clock: { sleep: (ms) => new Promise((resolve) => platform.setTimeout(resolve, ms)) },
    audio: webAudio(() => new AudioContext()),
    narrator: (setting) =>
      setting.kind === "server"
        ? httpNarrator((url, init) => platform.fetch(url, init), setting.url)
        : workerNarrator(() => new Worker(new URL("./narrator/worker.ts", import.meta.url), { type: "module" })),
    projects: async (workspace) => loadProjects(workspace, modules, await esbuildReady(), PLAYER),
    store: opfsStore(() => (cues ??= cueFolder(platform.navigator.storage)), digest),
    onError: (show) => {
      platform.addEventListener("error", (event) => {
        show(event.error instanceof Error ? event.error.message : event.message);
      });
      platform.addEventListener("unhandledrejection", (event) => {
        const reason: unknown = event.reason;
        show(reason instanceof Error ? reason.message : String(reason));
      });
    },
    settings: {
      load: () => platform.localStorage.getItem(SETTINGS),
      save: (text) => {
        platform.localStorage.setItem(SETTINGS, text);
      },
      clear: () => {
        platform.localStorage.removeItem(SETTINGS);
      },
    },
  };
  runApp(services, defaults, files);
}
