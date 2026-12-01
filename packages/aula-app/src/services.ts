// The app's browser services, made from the globals that the entry file passes in (`window`):
// time, Web Audio, the narrators (a worker for Kokoro on WebGPU, a worker for tiny-voca on
// WebAssembly, `fetch` for a narration server), esbuild-wasm and Blob-URL modules for the
// workspace's code, OPFS for narrated cues. `startApp` is the whole app.

import * as esbuild from "esbuild-wasm";
import esbuildWasm from "esbuild-wasm/esbuild.wasm?url";

import { runApp, type Services } from "./app.ts";
import { SOURCE_PREFIX } from "@beff/aula-bundle";
import { registerSourceMap } from "./build/frames.ts";
import { opfsStore } from "./build/store.ts";
import { loadProjects, type ModulesLike } from "./build/workspace.ts";
import type { FilesModule } from "./capabilities.ts";
import { httpNarrator } from "./narrator/http.ts";
import { workerNarrator } from "./narrator/webgpu.ts";
import { kokoroId, tinyVocaId, type Narrator as NarratorLike } from "@beff/aula-narration";
import { webAudio } from "./webaudio.ts";

/** The browser globals the app uses: the entry file passes `window`. */
export interface Platform {
  document: Document;
  requestAnimationFrame(callback: () => void): number;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  AudioContext: new () => AudioContext;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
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

/** The build's one narrator: `aula web`'s own narration API (`POST /speak` on the page's
 * server), Kokoro on WebGPU in this browser, or tiny-voca (voice F2 or M2) on WebAssembly in
 * this browser. */
export type Narrator = "server" | "webgpu" | "tiny-voca-f2" | "tiny-voca-m2";

/** The narrator `narrator` of `platform`. */
function narratorOf(platform: Platform, narrator: Narrator): NarratorLike {
  const { Worker } = platform;
  switch (narrator) {
    case "server":
      return httpNarrator((url, init) => platform.fetch(url, init));
    case "webgpu":
      return workerNarrator(
        kokoroId("webgpu"),
        () => new Worker(new URL("./narrator/worker.ts", import.meta.url), { type: "module" }),
      );
    case "tiny-voca-f2":
    case "tiny-voca-m2": {
      const voice = narrator === "tiny-voca-f2" ? "F2" : "M2";
      return workerNarrator(
        tinyVocaId(voice, "wasm"),
        () => new Worker(new URL("./narrator/tiny-voca-worker.ts", import.meta.url), { type: "module", name: voice }),
      );
    }
  }
}

/** Starts the app on `platform`, with the build's narrator and the entry's files module. */
export function startApp(platform: Platform, narrator: Narrator, files: FilesModule): void {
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
    narrator: narratorOf(platform, narrator),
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
  };
  runApp(services, files);
}
