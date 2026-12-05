// The build worker, an entry file: the page starts it (src/services.ts), and it runs the build
// of the videos off the page's thread (host.ts). It makes the capabilities from the worker's
// globals: Blob-URL modules for workspace bundles, and a lazy `esbuild-wasm` `Bundler` that is
// only dynamically imported when the viewer opens a `.zip` file.
//
// It is an entry chunk of the app's build (`assets/<id>/build-worker.js`, vite.ts), not a Vite
// worker bundle: so it shares the modules of `@beff/aula` with `assets/<id>/aula.js`, which the
// workspace's bundles import. The engine that runs the projects is the one that their code calls.
//
// Its one handler: an error that went up (an error event, or a rejection that no code handles)
// goes to the page, with its stack at the original places of the workspace's files. The page stops
// the app with it (crash.ts).

import { type Bundler, SOURCE_PREFIX } from "@beff/aula-bundle";
import type { ModulesLike } from "@beff/aula-project";

import { crashOf } from "../crash.ts";
import { frames, registerSourceMap } from "./frames.ts";
import { buildHost } from "./host.ts";
import type { FromBuild, ToBuild } from "./protocol.ts";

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

/** The packages that the page provides: the entry chunks `assets/<id>/aula.js` and
 * `assets/<id>/aula-method.js` beside this file. The workspace's bundles import them by these URLs, so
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

let bundlerPromise: Promise<Bundler> | null = null;

/** Lazily imports and initializes `esbuild-wasm` only when needed (opening a `.zip` file). */
function loadBrowserBundler(): Promise<Bundler> {
  bundlerPromise ??= (async () => {
    const start = performance.now();
    const [esbuild, wasm] = await Promise.all([import("esbuild-wasm"), import("esbuild-wasm/esbuild.wasm?url")]);
    // This worker's own thread: esbuild needs no worker of its own.
    await esbuild.initialize({ wasmURL: wasm.default, worker: false });
    console.log(`aula: esbuild loaded in ${((performance.now() - start) / 1000).toFixed(1)} s`);
    return esbuild;
  })();
  return bundlerPromise;
}

/** Posts the timing-warning texts to `aula web` (`POST /warnings`). A Pages build or a project zip
 * has no such route (404): that is fine. Any other status goes up to the worker's error handler. */
const reportWarnings = (texts: readonly string[]): void => {
  void fetch(new URL("/warnings", self.location.origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(texts),
  }).then((response) => {
    if (response.ok || response.status === 404) return;
    throw new Error(`POST /warnings: ${String(response.status)}`);
  });
};

const host = buildHost({
  post,
  bundler: loadBrowserBundler,
  modules,
  player: PLAYER,
  reportWarnings,
});

self.addEventListener("message", (event: MessageEvent<ToBuild>) => {
  host(event.data);
});
