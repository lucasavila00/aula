// The entry file of the GitHub Pages build: the page of src/main.ts, with `files` and `build`
// made in the browser (src/pages/) instead of by the Node server. This file only wires the
// capabilities: the folder the viewer opens (File System Access), esbuild-wasm, Blob-URL
// modules, OPFS, the narrator (Kokoro on WebGPU, or a Kokoro server given by `?narrator=<url>`),
// time and Web Audio. Only this file touches the browser's globals.

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import esbuildWasm from "esbuild-wasm/esbuild.wasm?url";

import type { AudioCapability, BuildCapability, ClockCapability, FilesCapability, NarratorLike } from "./capabilities.ts";
import { httpNarrator } from "./narrator/http.ts";
import { workerNarrator } from "./narrator/webgpu.ts";
import { SOURCE_PREFIX } from "./pages/bundle.ts";
import { registerSourceMap } from "./pages/callsites.ts";
import { directoryCheckout } from "./pages/checkout.ts";
import { wireOpener } from "./pages/opener.ts";
import { opfsStore } from "./pages/store.ts";
import { localVideos } from "./pages/videos.ts";
import { localWorkspace } from "./pages/workspace.ts";
import { start } from "./start.ts";
import { Page } from "./view.ts";
import { webAudio } from "./webaudio.ts";

/** The engine module, the entry chunk `assets/lonim.js` beside this file's chunk: the scene
 * bundles import it by this URL, so they share the page's engine. */
const ENGINE = new URL("./lonim.js", import.meta.url).href;

const server = new URLSearchParams(location.search).get("narrator");
const narrator: NarratorLike = server
  ? httpNarrator((url, init) => fetch(url, init), server)
  : workerNarrator(() => new Worker(new URL("./narrator/worker.ts", import.meta.url), { type: "module" }));

const ready = esbuild.initialize({ wasmURL: esbuildWasm });
let folder: FileSystemDirectoryHandle | null = null;

const digest = async (text: string): Promise<string> => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
const store = opfsStore(
  () => navigator.storage.getDirectory().then((root) => root.getDirectoryHandle("narrated-sections", { create: true })),
  digest,
);

const capabilities = Capabilities.create<AudioCapability | BuildCapability | ClockCapability | FilesCapability>({
  ...localVideos(
    Capabilities.create({
      workspace: {
        projects: async () => {
          if (!folder) return [];
          await ready;
          const modules = {
            load: async ({ code, map }: { code: string; map: string }) => {
              const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
              registerSourceMap(url, map, SOURCE_PREFIX);
              return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
            },
          };
          return localWorkspace(directoryCheckout(folder), modules, esbuild, ENGINE).projects();
        },
      },
      narrator,
      store,
    }),
  ),
  clock: { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
  audio: webAudio(() => new AudioContext()),
});

/** The folder opened last, in IndexedDB. */
const folders = (): Promise<IDBObjectStore> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open("lonim-pages", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("folders");
    request.onsuccess = () => resolve(request.result.transaction("folders", "readwrite").objectStore("folders"));
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed"));
  });

const page = new Page(document);
const app = start(capabilities, page, (callback) => requestAnimationFrame(callback));
const button = document.querySelector("button.open");
if (!(button instanceof HTMLButtonElement)) throw new Error("the page has no open button");
wireOpener(
  button,
  page,
  {
    pick: () => ("showDirectoryPicker" in window ? window.showDirectoryPicker({ mode: "read" }) : null),
    recall: async () => {
      const request = (await folders()).get("last");
      return new Promise((resolve) => {
        request.onsuccess = () => resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null);
        request.onerror = () => resolve(null);
      });
    },
    remember: async (picked) => {
      (await folders()).put(picked, "last");
    },
    permitted: async (picked, ask) =>
      (await (ask ? picked.requestPermission({ mode: "read" }) : picked.queryPermission({ mode: "read" }))) ===
      "granted",
  },
  async (picked) => {
    folder = picked;
    await app.list();
  },
);
