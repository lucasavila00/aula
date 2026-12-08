// The engine component, loaded on its first use. An import of @beff/aula does no async work: a
// module that imports it (a worker, a test, a project) is ready at once. `loadEngine()` compiles
// the core wasm files of the component and instantiates it with the host (host.ts) one time;
// each caller gets the same promise. The engine's functions are synchronous, so the operation
// that runs project code awaits `loadEngine()` first (`loadProject`, `loadProjects`), and so does
// an entry file that calls the engine directly.

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as MusicExports from "./generated/interfaces/aula-engine-music.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import * as host from "./host.ts";
import { fault } from "./errors.ts";

type Engine = typeof EngineExports;
type Tts = typeof TtsExports;
type Music = typeof MusicExports;
type Root = Awaited<ReturnType<typeof instantiate>>;

/** A compiled core module. */
export interface CoreModule {
  readonly coreModule?: never;
}
/** The part of the WebAssembly API that the load uses: the lib of this package (es2024, Node)
 * has no WebAssembly types, and it runs in Node and in the browser. */
declare const WebAssembly: {
  compile(bytes: Uint8Array | ArrayBuffer): Promise<CoreModule>;
  compileStreaming(source: Response): Promise<CoreModule>;
  instantiate(module: CoreModule, imports?: Record<string, unknown>): Promise<CoreInstance>;
  Memory: abstract new (...args: never[]) => CoreMemory;
};
/** An instance of a core module: its exports, which the load reads only as `unknown`. (`never`
 * makes it fit the type of jco's `instantiateCore` where the lib has the WebAssembly types.) */
interface CoreInstance {
  readonly exports: Readonly<Record<string, never>>;
}
/** A wasm memory: its bytes now. */
interface CoreMemory {
  readonly buffer: ArrayBuffer;
}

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

/** The G2P's data files (#600): the prebuilt tables of crates/aula-g2p, copied into
 * `generated/` by `scripts/engine-build.ts`. Each URL is written out, so that a bundler
 * finds the file, as with the core wasm files. */
const G2PDATA: Readonly<Record<string, URL>> = {
  "gb_gold.bin": new URL("./generated/gb_gold.bin", import.meta.url),
  "gb_silver.bin": new URL("./generated/gb_silver.bin", import.meta.url),
  "spacy_en.bin": new URL("./generated/spacy_en.bin", import.meta.url),
  "tagger.bin": new URL("./generated/tagger.bin", import.meta.url),
  "symbols.bin": new URL("./generated/symbols.bin", import.meta.url),
};

/** The engine before `loadEngine()`: each use fails with the fix. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each property of the proxy throws
const unloaded = new Proxy({} as Engine, {
  get: (_, name): never =>
    fault(
      `the aula engine is not loaded (engine.${String(name)})`,
      "await loadEngine() before the first call to the engine",
    ),
});

/** The engine's functions: `unloaded` until `loadEngine()` is done. A live binding: the modules
 * that import it see the loaded engine. */
export let engine: Engine = unloaded;
/** The narrator's inference engine (crates/aula-tts): `unloaded` until `loadEngine()` is done. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same proxy: each use throws
export let tts: Tts = unloaded as unknown as Tts;
/** The music bed (crates/aula-engine/src/music.rs): `unloaded` until `loadEngine()` is done. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same proxy: each use throws
export let music: Music = unloaded as unknown as Music;
let root: Root | undefined;
/** The memories of the core instances of the engine component: `engineMemoryBytes()` sums them. */
const memories = new Set<CoreMemory>();
let loading: Promise<void> | undefined;
let data: Promise<void> | undefined;

/** The files of the engine, read and compiled one time by the main thread of a worker pool and
 * given to its workers: a worker then loads the engine with no download and no compile of its own
 * (#939). */
export interface EngineFiles {
  /** The compiled core modules of the component, by name. */
  readonly modules: Readonly<Record<string, CoreModule>>;
  /** The bytes of the G2P data, by name. */
  readonly g2p: Readonly<Record<string, Uint8Array>>;
}

/** The files that the main thread gives (`useEngineFiles`), or undefined: this thread reads them. */
let given: (() => Promise<EngineFiles>) | undefined;
let files: Promise<EngineFiles> | undefined;

/** Reads and compiles the files of the engine, on the first call only. With `shared`, the bytes of
 * the G2P data are in one `SharedArrayBuffer` each, which every worker reads with no copy (a page
 * that is cross-origin isolated, or Node); else each worker gets a copy. */
export function engineFiles(shared: boolean): Promise<EngineFiles> {
  files ??= (async () => {
    const names = Object.keys(CORE);
    const compiled = await Promise.all(names.map(async (name) => compile(CORE[name] ?? fault(`no core file ${name}`))));
    const data = await Promise.all(
      Object.entries(G2PDATA).map(async ([name, url]): Promise<[string, Uint8Array]> => {
        const read = await bytes(url);
        if (!shared) return [name, read];
        const copy = new Uint8Array(new SharedArrayBuffer(read.byteLength));
        copy.set(read);
        return [name, copy];
      }),
    );
    return {
      modules: Object.fromEntries(names.map((name, i) => [name, compiled[i] ?? fault(`no core file ${name}`)])),
      g2p: Object.fromEntries(data),
    };
  })();
  return files;
}

/** The engine of this thread (a worker of a pool) loads from the files that `get` gives (the
 * main thread's `engineFiles`). Call it before the first `loadEngine()`. */
export function useEngineFiles(get: () => Promise<EngineFiles>): void {
  given = get;
}

/** The compiled core module `name`: from the main thread, or compiled here. */
async function coreModule(name: string): Promise<CoreModule> {
  if (given !== undefined) return (await given()).modules[name] ?? fault(`the engine files have no core file ${name}`);
  return compile(CORE[name] ?? fault(`the engine component has no core file ${name}`));
}

/** The bytes of the G2P data file `name`: from the main thread, or read here. */
async function g2pBytes(name: string): Promise<Uint8Array> {
  if (given !== undefined) return (await given()).g2p[name] ?? fault(`the engine files have no G2P file ${name}`);
  return bytes(G2PDATA[name] ?? fault(`the G2P data has no file ${name}`));
}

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
      instantiate(
        (path) => coreModule(path),
        { "aula:engine/host": host, "aula:engine/types": {} },
        async (module: CoreModule, imports?: Record<string, unknown>) => {
          const instance = await WebAssembly.instantiate(module, imports);
          for (const value of Object.values<unknown>(instance.exports)) {
            if (value instanceof WebAssembly.Memory) memories.add(value);
          }
          return instance;
        },
      ),
    );
    root = loaded;
    engine = loaded.engine;
    tts = loaded.tts;
    music = loaded.music;
  })();
  return loading;
}

/** The bytes of the wasm memories of the engine component now, all core instances together. A
 * wasm memory does not get smaller, so after a call this is the peak of that call and of the
 * calls before it. 0 before `loadEngine()`. For the stress bench (packages/dev-scripts/stress.ts):
 * it is not a part of `@beff/aula`. */
export function engineMemoryBytes(): number {
  let sum = 0;
  for (const memory of memories) sum += memory.buffer.byteLength;
  return sum;
}

/** The bytes at `url`: a file in Node, else a download. */
async function bytes(url: URL): Promise<Uint8Array> {
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    return readFile(url);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url.href}: HTTP ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Downloads the G2P's data and gives it to the engine, on the first call only: every call
 * gives the same promise. Call it after `loadEngine()` where words are read (the narrator,
 * the checks): the data is not compiled into the engine any more (#600), so the engine's G2P
 * functions fail without it. */
export function initG2p(): Promise<void> {
  data ??= (async () => {
    const [gold, silver, spacy, tagger, symbols] = await Promise.all([
      g2pBytes("gb_gold.bin"),
      g2pBytes("gb_silver.bin"),
      g2pBytes("spacy_en.bin"),
      g2pBytes("tagger.bin"),
      g2pBytes("symbols.bin"),
    ]);
    await loadEngine();
    engine.loadG2pData(gold, silver, spacy, tagger, symbols);
  })();
  return data;
}

/** True when `value` is the error of a WIT `result` of the engine (jco's ComponentError). */
export function isComponentError(value: unknown): value is Error & { readonly payload: unknown } {
  // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives it
  return root !== undefined && root._util.isComponentError(value);
}
