// The browser's services for the app, shared by both entry files: time, Web Audio, the
// narrators (a worker for Kokoro on WebGPU, `fetch` for a narration server), esbuild-wasm and
// Blob-URL modules for the workspace's code, OPFS for narrated chapters, localStorage for the
// settings. With the entry module's other files (main.ts, pages.ts, narrator/worker.ts), this is
// the only code that touches the browser's globals. `startApp` is the whole app.

import * as esbuild from "esbuild-wasm";
import esbuildWasm from "esbuild-wasm/esbuild.wasm?url";

import { runApp, type Services } from "./app.ts";
import { SOURCE_PREFIX } from "./build/bundle.ts";
import { registerSourceMap } from "./build/callsites.ts";
import { opfsStore } from "./build/store.ts";
import { loadProjects, type ModulesLike } from "./build/workspace.ts";
import type { FilesModule } from "./capabilities.ts";
import { httpNarrator } from "./narrator/http.ts";
import { workerNarrator } from "./narrator/webgpu.ts";
import type { Settings } from "./settings.ts";
import { webAudio } from "./webaudio.ts";

/** The engine module, the entry chunk `assets/lonim.js` beside this file's chunk: the
 * workspace's bundles import it by this URL, so they share the page's engine. */
const ENGINE = new URL("./lonim.js", import.meta.url).href;

const SETTINGS = "lonim.settings";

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

const digest = async (text: string): Promise<string> => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

/** Starts the app with the build's default settings and the entry's files module. */
export function startApp(defaults: Settings, files: FilesModule): void {
  const services: Services = {
    document,
    frame: (callback) => requestAnimationFrame(callback),
    clock: { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
    audio: webAudio(() => new AudioContext()),
    narrator: (setting) =>
      setting.kind === "server"
        ? httpNarrator((url, init) => fetch(url, init), setting.url)
        : workerNarrator(() => new Worker(new URL("./narrator/worker.ts", import.meta.url), { type: "module" })),
    projects: async (workspace) => loadProjects(workspace, modules, await esbuildReady(), ENGINE),
    store: opfsStore(
      () =>
        navigator.storage.getDirectory().then((root) => root.getDirectoryHandle("narrated-chapters", { create: true })),
      digest,
    ),
    settings: {
      load: () => localStorage.getItem(SETTINGS),
      save: (text) => {
        localStorage.setItem(SETTINGS, text);
      },
      clear: () => {
        localStorage.removeItem(SETTINGS);
      },
    },
  };
  runApp(services, defaults, files);
}
