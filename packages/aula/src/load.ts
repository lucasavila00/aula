// The engine component, loaded on its first use. An import of @beff/aula does no async work: a
// module that imports it (a worker, a test, a project) is ready at once. `loadEngine()` compiles
// the core wasm files of the component and instantiates it with the host (host.ts) one time;
// each caller gets the same promise. The engine's functions are synchronous, so the operation
// that runs project code awaits `loadEngine()` first (`loadProject`, `loadProjects`), and so does
// an entry file that calls the engine directly.

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import * as host from "./host.ts";
import { fault } from "./errors.ts";

type Engine = typeof EngineExports;
type Tts = typeof TtsExports;
type Root = Awaited<ReturnType<typeof instantiate>>;

/** A compiled core module. */
interface CoreModule {
  readonly coreModule?: never;
}
/** The part of the WebAssembly API that the load uses: the lib of this package (es2024, Node)
 * has no WebAssembly types, and it runs in Node and in the browser. */
declare const WebAssembly: {
  compile(bytes: Uint8Array | ArrayBuffer): Promise<CoreModule>;
  compileStreaming(source: Response): Promise<CoreModule>;
};

/** The core wasm files of the component, by the name that jco gives them: the engine with
 * eSpeak NG plugged in (scripts/engine-build.ts). Each URL is written out, so that a bundler
 * finds the file. */
const CORE: Readonly<Record<string, URL>> = {
  "aula.core.wasm": new URL("./generated/aula.core.wasm", import.meta.url),
  "aula.core2.wasm": new URL("./generated/aula.core2.wasm", import.meta.url),
  "aula.core3.wasm": new URL("./generated/aula.core3.wasm", import.meta.url),
  "aula.core4.wasm": new URL("./generated/aula.core4.wasm", import.meta.url),
  "aula.core5.wasm": new URL("./generated/aula.core5.wasm", import.meta.url),
  "aula.core6.wasm": new URL("./generated/aula.core6.wasm", import.meta.url),
  "aula.core7.wasm": new URL("./generated/aula.core7.wasm", import.meta.url),
  "aula.core8.wasm": new URL("./generated/aula.core8.wasm", import.meta.url),
  "aula.conditional-suspending-3-i32-to-void.wasm": new URL(
    "./generated/aula.conditional-suspending-3-i32-to-void.wasm",
    import.meta.url,
  ),
};

/** The engine before `loadEngine()`: each use fails with the fix. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each property of the proxy throws
const unloaded = new Proxy({} as Engine, {
  get: (_, name): never =>
    fault(
      `the aula engine is not loaded (engine.${String(name)})`,
      'await loadEngine() of "@beff/aula/run" before the first call to the engine',
    ),
});

/** The engine's functions: `unloaded` until `loadEngine()` is done. A live binding: the modules
 * that import it see the loaded engine. */
export let engine: Engine = unloaded;
/** The narrator's inference engine (crates/aula-tts): `unloaded` until `loadEngine()` is done. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same proxy: each use throws
export let tts: Tts = unloaded as unknown as Tts;
let root: Root | undefined;
let loading: Promise<void> | undefined;

/** The compiled core module at `url`: a file in Node, else a download. */
async function compile(url: URL): Promise<CoreModule> {
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    return WebAssembly.compile(await readFile(url));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url.href}: HTTP ${String(response.status)}`);
  return response.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}

/** Loads the engine: on the first call only; every call gives the same promise. */
export function loadEngine(): Promise<void> {
  loading ??= (async () => {
    // jco's `instantiate` gives the root, or a promise of it when the core modules come from
    // a promise, as here.
    const loaded = await Promise.resolve(
      instantiate((path) => compile(CORE[path] ?? fault(`the engine component has no core file ${path}`)), {
        "aula:engine/host": host,
        "aula:engine/types": {},
      }),
    );
    root = loaded;
    engine = loaded.engine;
    tts = loaded.tts;
  })();
  return loading;
}

/** True when `value` is the error of a WIT `result` of the engine (jco's ComponentError). */
export function isComponentError(value: unknown): value is Error & { readonly payload: unknown } {
  // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives it
  return root !== undefined && root._util.isComponentError(value);
}
