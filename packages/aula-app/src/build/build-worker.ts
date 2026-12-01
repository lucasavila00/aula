// The build worker, an entry file: the page starts it (src/services.ts), and it runs the build
// of the videos off the page's thread (host.ts). It makes the capabilities from the worker's
// globals: esbuild-wasm (on this thread), Blob-URL modules for the workspace's bundles, OPFS for
// the narrated cues, `fetch` and timers.
//
// It is an entry chunk of the app's build (`assets/build-worker.js`, vite.ts), not a Vite
// worker bundle: so it shares the modules of `@beff/aula` with `assets/aula.js`, which the
// workspace's bundles import. The engine that runs the projects is the one that their code calls.
//
// Its one handler: an error that went up (an error event, or a rejection that no code handles)
// goes to the page, with its stack at the original places of the workspace's files. The page stops
// the app with it (crash.ts).

import * as esbuild from "esbuild-wasm";
import esbuildWasm from "esbuild-wasm/esbuild.wasm?url";

import { SOURCE_PREFIX } from "@beff/aula-bundle";
import type { ModulesLike } from "@beff/aula-project";

import { crashOf } from "../crash.ts";
import { frames, registerSourceMap } from "./frames.ts";
import { buildHost } from "./host.ts";
import type { FromBuild, ToBuild } from "./protocol.ts";
import { opfsStore } from "./store.ts";

const post = (message: FromBuild, transfer: Transferable[] = []): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message, { transfer });
};

/** Gives `error` to the page, which stops the app. */
const fail = (error: unknown): void => {
  const crash = crashOf(error, frames);
  post({ kind: "error", message: crash.message, stack: crash.stack.map((line) => `    ${line}`).join("\n") });
};
self.addEventListener("error", (event) => {
  event.preventDefault();
  fail(event.error ?? new Error(event.message));
});
self.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  fail(event.reason);
});

/** The packages that the page provides: the entry chunks `assets/aula.js` and
 * `assets/aula-method.js` beside this file. The workspace's bundles import them by these URLs, so
 * they share this worker's engine. */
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

/** The hex SHA-256 of a text. */
const digest = async (text: string): Promise<string> => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

/** The OPFS folder of the narrated cues. */
let cues: Promise<FileSystemDirectoryHandle> | null = null;
const cueFolder = async (): Promise<FileSystemDirectoryHandle> => {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle("narrated-cues", { create: true });
};

const host = buildHost({
  post,
  esbuild: async () => {
    // This worker's own thread: esbuild needs no worker of its own.
    ready ??= esbuild.initialize({ wasmURL: esbuildWasm, worker: false });
    await ready;
    return esbuild;
  },
  modules,
  player: PLAYER,
  store: opfsStore(() => (cues ??= cueFolder()), digest),
  fetch: (url, init) => fetch(url, init),
  timer: {
    after: (ms, run) => {
      const id = setTimeout(run, ms);
      return () => {
        clearTimeout(id);
      };
    },
  },
});

self.addEventListener("message", (event: MessageEvent<ToBuild>) => {
  host(event.data);
});
