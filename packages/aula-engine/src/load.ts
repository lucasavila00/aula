// The engine component. An import of @beff/aula does no async work: a module that imports it (a
// worker, a test, a project) is ready at once. An entry awaits `getEngineMemoized(capabilities)`
// once: it makes the client (`engineClient`), from the core modules that `assets.wasm` gives
// (compiled from the files, or the modules of the parent thread), and keeps it under
// `engine:loaded` in `runStorage`. Sync code takes `capabilities` and gets the loaded engine with
// `getEngine(capabilities)`.

import type { Capabilities } from "@beff/diy";

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as MusicExports from "./generated/interfaces/aula-engine-music.js";
import type * as SiteExports from "./generated/interfaces/aula-engine-site.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import { type EngineHost, engineHost } from "./host.ts";
import { CORE } from "./core-files.ts";
import { diagnosticErrors, EngineStop } from "./engine-errors.ts";
import { AulaError, fault, parseJson } from "./errors.ts";
import {
  type AssetsCapability,
  browserFiles,
  browserG2p,
  type EngineFiles,
  type EngineG2p,
  type NativeG2p,
} from "./files.ts";
import type { NarrationCatalog, NarrationLanguage } from "./generated/site.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";
import { once, type RunStorageCapability } from "./run-storage.ts";

type Root = Awaited<ReturnType<typeof instantiate>>;

/** A compiled core module. */
export interface CoreModule {
  // The fields of the wasm module are the generated glue's business; aula only passes it on.
}
/** The part of the WebAssembly API that the load uses: the lib of this package (es2024)
 * has no WebAssembly types. */
declare const WebAssembly: {
  instantiate(module: CoreModule, imports?: Record<string, unknown> | null | undefined): Promise<CoreInstance>;
  Memory: abstract new (...args: never[]) => CoreMemory;
  Module: abstract new (...args: never[]) => CoreModule;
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

/** The engine component: its functions (`engine`), the text and the times of the speech (`tts`,
 * `speech.rs` of the crate of the engine), the music bed (`music`, crates/aula-stage/src/music.rs) and
 * the paths of a site (`site`, the crate of the site paths). Each client is a new instance: two clients share no state. */
export interface EngineClient {
  readonly engine: Omit<typeof EngineExports, keyof EngineClient["report"]>;
  /** Keeps `f`, a callback, for the engine: the id that a call of the engine takes. */
  readonly register: (f: (...args: never[]) => unknown) => number;
  /** The functions that read an error, name its files and write the diagnostics and the report of a check, of an
   * instance that runs only them: they work also after a trap stopped the engine. */
  readonly report: Pick<
    typeof EngineExports,
    | "CheckRun"
    | "checkErrorJson"
    | "hostFileName"
    | "packagePath"
    | "renderDiagnostics"
    | "stackFrames"
    | "syntaxPlace"
    | "thrownDiagnostic"
  >;
  /** What stopped the engine (a trap, or a full call stack: `fullStack`): each later call throws `error`. `ends`
   * takes an error of the code of the chapter, and is true when the engine is stopped. `at` gives `error` its
   * diagnostic at the line of the chapter. */
  readonly stop: {
    readonly error: Error | null | undefined;
    readonly fullStack: Error | null | undefined;
    ends(thrown: unknown): boolean;
    at(placed: Diagnostic): Error;
  };
  readonly tts: typeof TtsExports;
  readonly music: typeof MusicExports;
  readonly site: Omit<typeof SiteExports, "catalog">;
  /** The narration languages, the voices, the music library and the shared numbers. */
  readonly catalog: NarrationCatalog;
  /** True when `value` is the error of the `diagnostic` that a WIT `result` of this engine
   * returned: each call of the engine throws that diagnostic as an AulaError. */
  isEngineError(value: unknown): value is Error & { readonly diagnostic: Diagnostic };
  /** The bytes of the wasm memories of this engine now, all core instances together. A wasm
   * memory does not get smaller, so after a call this is the peak of that call and of the calls
   * before it. For aula's own stress bench. */
  memoryBytes(): number;
}

/** The capabilities that load the engine: its own files, and, in the bag of the program, `engineFiles`
 * for its `files` import and `nativeG2p` for its `g2p` import. A browser has none of the two: these imports only return
 * errors. */
type EngineCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** Whether the bag has the files of the engine: only that of the program has. */
// diy-ignore-next-line -- checks the optional engineFiles capability outside the declared union
function hasEngineFiles(capabilities: EngineCapabilities): capabilities is EngineCapabilities & {
  readonly engineFiles: EngineFiles;
} {
  return "engineFiles" in capabilities;
}

/** Whether the bag has a G2P in native code: only that of the program has. */
// diy-ignore-next-line -- checks the optional nativeG2p capability outside the declared union
function hasNativeG2p(capabilities: EngineCapabilities): capabilities is EngineCapabilities & {
  readonly nativeG2p: NativeG2p;
} {
  return "nativeG2p" in capabilities;
}

/** The compiled core modules of the engine, by the `href` of each file (`getEngineModulesMemoized`). A
 * `WebAssembly.Module` can be posted to a thread: a worker gets them from its parent, and does not
 * compile them again. */
export type EngineModules = Readonly<Record<string, unknown>>;

/** A new instance of the engine from its compiled core modules (`getEngineModulesMemoized`) and its
 * `files` and `g2p` imports. It keeps no state outside the client.
 */
export async function engineClient(modules: EngineModules, files: EngineFiles, g2p: EngineG2p): Promise<EngineClient> {
  const coreModule = (name: string): CoreModule => {
    const module = modules[CORE[name]?.href ?? name];
    if (!(module instanceof WebAssembly.Module)) fault(`the engine has no compiled core module ${name}`);
    return module;
  };
  /** A new instance: its interfaces, its host, and the bytes of its memories. */
  const instance = async (): Promise<{ root: Root; host: EngineHost; bytes: () => number }> => {
    const host = engineHost();
    const memories = new Set<CoreMemory>();
    // jco's `instantiate` gives the root, or a promise of it when the core modules come from
    // a promise, as here.
    const root: Root = await Promise.resolve(
      instantiate(
        async (path) => coreModule(path),
        {
          "aula:engine/files": files,
          "aula:engine/g2p": g2p,
          "aula:engine/host": host.imports,
          "aula:engine/types": {},
        },
        async (module: CoreModule, imports?: Record<string, unknown> | null | undefined) => {
          const core = await WebAssembly.instantiate(module, imports);
          for (const value of Object.values<unknown>(core.exports)) {
            if (value instanceof WebAssembly.Memory) memories.add(value);
          }
          return core;
        },
      ),
    );
    const bytes = (): number => {
      let sum = 0;
      for (const memory of memories) sum += memory.buffer.byteLength;
      return sum;
    };
    return { root, host, bytes };
  };
  const [{ root, host, bytes }, { root: reporter }] = await Promise.all([instance(), instance()]);
  const thrown = new WeakSet<AulaError>();
  // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives
  const stop = new EngineStop(host, bytes, () => root._util.stop());
  const surface = diagnosticErrors(thrown, stop, host);
  const { catalog: catalogJson, ...site } = surface(root.site);
  const catalog = parseJson(catalogJson());
  if (catalog._tag === "Left") throw catalog.left;
  return {
    engine: surface(root.engine),
    register: (f) => host.register(f),
    report: reporter.engine,
    stop,
    tts: surface(root.tts),
    music: surface(root.music),
    site,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- this engine wrote it from the Rust type that the TypeScript type comes from
    catalog: catalog.right as NarrationCatalog,
    isEngineError: (value): value is AulaError => value instanceof AulaError && thrown.has(value),
    memoryBytes: bytes,
  };
}

/** The compiled core modules of the engine, by the `href` of each file: made one time for the run
 * (`assets.wasm`). The main thread gives them to its workers. */
export function getEngineModulesMemoized(capabilities: EngineCapabilities): Promise<EngineModules> {
  return once(capabilities, "engine-modules", async () => {
    const urls = Object.values(CORE);
    const compiled = await Promise.all(urls.map((url) => capabilities.assets.wasm(url)));
    return Object.fromEntries(urls.map((url, i) => [url.href, compiled[i]]));
  });
}

/** The engine of the run: made one time, on the first call. It keeps the promise under `engine`
 * and, when it resolves, the client under `engine:loaded` for `getEngine(capabilities)`. */
export function getEngineMemoized(capabilities: EngineCapabilities): Promise<EngineClient> {
  return once(capabilities, "engine", async () => {
    const modules = await getEngineModulesMemoized(capabilities);
    const files = hasEngineFiles(capabilities) ? capabilities.engineFiles : browserFiles;
    const g2p = hasNativeG2p(capabilities) ? capabilities.nativeG2p : browserG2p;
    const client = await engineClient(modules, files, g2p);
    capabilities.runStorage.set("engine:loaded", client);
    return client;
  });
}

/** The engine that the entry already loaded into the bag with `getEngineMemoized(capabilities)`.
 * Before that load it is a fault with a hint. */
export function getEngine(capabilities: Capabilities<RunStorageCapability>): EngineClient {
  const client = capabilities.runStorage.get<EngineClient>("engine:loaded");
  if (client == null) {
    fault(
      "getEngine(capabilities) ran before the entry awaited the load of the engine",
      "await getEngineMemoized(capabilities) in the entry first",
    );
  }
  return client;
}

/** The error of a model file that could not be had. */
const downloadError = (message: string): AulaError =>
  new AulaError({
    severity: "error",
    code: "voice-download",
    message,
    hint: "check the network, and try again",
    stack: [],
    related: [],
  });

/** The engine with what it reads the text of `language` with: the neural G2P of the
 * language, which the engine runs, or the program in native code (`nativeG2p`). The model file of the G2P is on the asset host, and loads one time, on the first call for the language. The engine's G2P functions of
 * the language fail without it. Call this where text of the language is first read (the load of a
 * repository, a narrator). */
export function textEngine(capabilities: EngineCapabilities, language: NarrationLanguage): Promise<EngineClient> {
  return once(capabilities, `text-engine:${language}`, async () => {
    const client = await getEngineMemoized(capabilities);
    // The model is the first file of the row; its license files come after it.
    const [model] = client.catalog.textModels.find((one) => one.language === language)?.files ?? [];
    if (model == null) fault(`the catalog has no text model of ${language}`);
    if (hasNativeG2p(capabilities)) {
      const symbols = await capabilities.nativeG2p.load(language, model);
      if (symbols._tag === "Left") throw downloadError(symbols.left);
      client.engine.hostG2p(language, [...symbols.right]);
      return client;
    }
    const bytes = await capabilities.assets.hosted(model);
    if (bytes._tag === "Left") throw downloadError(bytes.left);
    client.engine.loadG2p(language, bytes.right);
    return client;
  });
}
