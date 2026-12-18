// The engine component. An import of @beff/aula does no async work: a module that imports it (a
// worker, a test, a project) is ready at once. `getEngineMemoized(capabilities)` makes the client
// (`engineClient`) on its first use, from the core modules that `assets.wasm` gives (compiled from
// the files, or the modules of the parent thread). The engine's functions are synchronous, so an
// operation awaits `getEngineMemoized(capabilities)` before it calls them.

import type { Capabilities } from "@beff/diy";

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as InstallExports from "./generated/interfaces/aula-engine-install.js";
import type * as MusicExports from "./generated/interfaces/aula-engine-music.js";
import type * as SiteExports from "./generated/interfaces/aula-engine-site.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import * as host from "./host.ts";
import { CORE, G2P_DATA } from "./capability.ts";
import { diagnosticErrors } from "./engine-errors.ts";
import { AulaError, fault } from "./errors.ts";
import { browserFiles, nodeFiles, type EngineFileHost, type EngineFs, type AssetsCapability } from "./files.ts";
import type { Diagnostic, NarrationLanguage } from "./generated/interfaces/aula-engine-types.js";
import { once, type RunStorageCapability } from "./run-storage.ts";

type Root = Awaited<ReturnType<typeof instantiate>>;

/** A compiled core module. */
export interface CoreModule {
  // The fields of the wasm module are the generated glue's business; aula only passes it on.
}
/** The part of the WebAssembly API that the load uses: the lib of this package (es2024, Node)
 * has no WebAssembly types, and it runs in Node and in the browser. */
declare const WebAssembly: {
  promising?: ((f: unknown) => unknown) | null | undefined;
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

/** The engine component: its functions (`engine`), the narrator's inference engine (`tts`,
 * crates/aula-voice-tts), the music bed (`music`, crates/aula-stage/src/music.rs), the paths
 * of a site (`site`, the crate of the site paths) and the plan of `aula install` (`install`,
 * crates/aula-install). Each client is a new instance: two clients share no state. */
export interface EngineClient {
  readonly engine: typeof EngineExports;
  readonly tts: typeof TtsExports;
  readonly music: typeof MusicExports;
  readonly site: typeof SiteExports;
  readonly install: typeof InstallExports;
  /** True when `value` is the error of the `diagnostic` that a WIT `result` of this engine
   * returned: each call of the engine throws that diagnostic as an AulaError. */
  isEngineError(value: unknown): value is Error & { readonly diagnostic: Diagnostic };
  /** The bytes of the wasm memories of this engine now, all core instances together. A wasm
   * memory does not get smaller, so after a call this is the peak of that call and of the calls
   * before it. For aula's own stress bench. */
  memoryBytes(): number;
}

/** The capabilities that load the engine: its files, and, when its bag has them, the synchronous
 * file operations of `capabilities.fs` for its `files` import. A bag with no `fs` (a browser, a
 * test that reads no file) gets the browser's `files` import, whose calls return errors. */
type EngineCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** Whether a capability bag has a file system: `fs` (a `FsCapability` or `EngineFsCapability`) is
 * not in every bag (a browser or a test that reads no file has none). */
// diy-ignore-next-line -- checks the optional fs capability outside the declared union
function hasEngineFs(capabilities: EngineCapabilities): capabilities is EngineCapabilities & {
  readonly fs?: EngineFs | null | undefined;
} {
  return "fs" in capabilities;
}

/** The compiled core modules of the engine, by the `href` of each file (`getEngineModulesMemoized`). A
 * `WebAssembly.Module` can be posted to a thread: a worker gets them from its parent, and does not
 * compile them again. */
export type EngineModules = Readonly<Record<string, unknown>>;

/** Where there is no JSPI, `WebAssembly.promising` is a function that gives its argument back until
 * the scope ends (`using`); then it is deleted again, also after an error. Undefined where there is
 * JSPI: nothing changes. */
function jspiShim(): Disposable | undefined | null {
  if (WebAssembly.promising != null) return undefined;
  WebAssembly.promising = (f) => f;
  return {
    [Symbol.dispose]: () => {
      delete WebAssembly.promising;
    },
  };
}

/** A new instance of the engine from its compiled core modules (`getEngineModulesMemoized`) and its
 * `files` import (none: the browser's). It keeps no state outside the client.
 *
 * jco's glue tests each export of the engine with `WebAssembly.promising` and drops the result
 * (`try { WebAssembly.promising(f) } catch {}`). Where there is no JSPI (Firefox,
 * Safari) each of these 185 tests throws, and a throw in the very long init function of the glue
 * costs about 25 ms: 5 s for the load. So while the glue runs, a missing `promising` is a
 * function that gives its argument back: the glue does the same, and the load takes about 0.1 s. */
export async function engineClient(
  modules: EngineModules,
  files?: EngineFileHost | EngineFs | null | undefined,
): Promise<EngineClient> {
  const source = files ?? browserFiles;
  const fileHost: EngineFileHost = typeof source === "object" && "read" in source ? source : nodeFiles(source);
  const memories = new Set<CoreMemory>();
  const coreModule = (name: string): CoreModule => {
    const module = modules[CORE[name]?.href ?? name];
    if (!(module instanceof WebAssembly.Module)) fault(`the engine has no compiled core module ${name}`);
    return module;
  };
  using shim = jspiShim();
  // jco's `instantiate` gives the root, or a promise of it when the core modules come from
  // a promise, as here.
  const root: Root = await Promise.resolve(
    instantiate(
      async (path) => coreModule(path),
      { "aula:engine/files": fileHost, "aula:engine/host": host, "aula:engine/types": {} },
      async (module: CoreModule, imports?: Record<string, unknown> | null | undefined) => {
        const instance = await WebAssembly.instantiate(module, imports);
        for (const value of Object.values<unknown>(instance.exports)) {
          if (value instanceof WebAssembly.Memory) memories.add(value);
        }
        return instance;
      },
    ),
  );
  const thrown = new WeakSet<AulaError>();
  // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives it
  const surface = diagnosticErrors((value) => root._util.isComponentError(value), thrown);
  return {
    engine: surface(root.engine),
    tts: surface(root.tts),
    music: surface(root.music),
    site: surface(root.site),
    install: surface(root.install),
    isEngineError: (value): value is AulaError => value instanceof AulaError && thrown.has(value),
    memoryBytes: () => {
      let sum = 0;
      for (const memory of memories) sum += memory.buffer.byteLength;
      return sum;
    },
  };
}

/** The names of the G2P data files of English, in the order of `loadG2pData`. */
const G2P_ORDER = ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin", "symbols.bin"] as const;

/** A narration language whose tagger is a file of the asset host: spaCy's `pt_core_news_sm` for
 * pt-BR and `es_core_news_sm` for es. */
export type TaggerLanguage = Exclude<NarrationLanguage, "en">;

/** The bytes of the G2P data file `name` of this package. */
const g2pFile = (capabilities: Capabilities<AssetsCapability>, name: string): Promise<Uint8Array> =>
  capabilities.assets.packaged(G2P_DATA[name] ?? fault(`the G2P data has no file ${name}`));

/** The compiled core modules of the engine, by the `href` of each file: made one time for the run
 * (`assets.wasm`). The main thread gives them to its workers. */
export function getEngineModulesMemoized(capabilities: EngineCapabilities): Promise<EngineModules> {
  return once(capabilities, "engine-modules", async () => {
    const urls = Object.values(CORE);
    const compiled = await Promise.all(urls.map((url) => capabilities.assets.wasm(url)));
    return Object.fromEntries(urls.map((url, i) => [url.href, compiled[i]]));
  });
}

/** The engine of the run: made one time, on the first call. */
export function getEngineMemoized(capabilities: EngineCapabilities): Promise<EngineClient> {
  return once(capabilities, "engine", async () => {
    const modules = await getEngineModulesMemoized(capabilities);
    const fs = hasEngineFs(capabilities) ? capabilities.fs : undefined;
    return engineClient(modules, fs == null ? browserFiles : nodeFiles(fs));
  });
}

/** The engine with the G2P data in it (English's text rules and tagger): loaded one time, on the
 * first call. The engine's G2P functions fail without the data. */
export function getG2pMemoized(capabilities: EngineCapabilities): Promise<EngineClient> {
  return once(capabilities, "g2p", async () => {
    const [client, [gold, silver, spacy, taggerFile, symbols]] = await Promise.all([
      getEngineMemoized(capabilities),
      Promise.all(G2P_ORDER.map((name) => g2pFile(capabilities, name))),
    ]);
    client.engine.loadG2pData(
      gold ?? fault("no G2P file gb_gold.bin"),
      silver ?? fault("no G2P file gb_silver.bin"),
      spacy ?? fault("no G2P file spacy_en.bin"),
      taggerFile ?? fault("no G2P file tagger.bin"),
      symbols ?? fault("no G2P file symbols.bin"),
    );
    return client;
  });
}

/** The tokenizer table of the tagger of each language. */
const SPACY: Readonly<Record<TaggerLanguage, string>> = { "pt-br": "spacy_pt.bin", es: "spacy_es.bin" };

/** The engine with the tagger of `language` in it, for the line breaks of captions: loaded one
 * time for each language, on the first call for it. English's tagger is in the G2P data (`getG2pMemoized`).
 * The tagger of pt-BR or es reads its files of the asset host, its tokenizer table and the symbol
 * table, and no file of English. */
export function getTaggerMemoized(
  capabilities: EngineCapabilities,
  language: NarrationLanguage,
): Promise<EngineClient> {
  if (language === "en") return getG2pMemoized(capabilities);
  return once(capabilities, `tagger:${language}`, async () => {
    const client = await getEngineMemoized(capabilities);
    const row = client.site.catalog().taggers.find((one) => one.language === language);
    if (row == null) fault(`the catalog has no tagger for ${language}`);
    const weights =
      row.files.find((file) => file.name.startsWith("tagger_")) ?? fault(`the tagger of ${language} has no weights`);
    const labels =
      row.files.find((file) => file.name.startsWith("labels_")) ?? fault(`the tagger of ${language} has no labels`);
    const [weightBytes, labelBytes, spacy, symbols] = await Promise.all([
      capabilities.assets.hosted(weights),
      capabilities.assets.hosted(labels),
      g2pFile(capabilities, SPACY[language]),
      g2pFile(capabilities, "symbols.bin"),
    ]);
    if (weightBytes._tag === "Left") throw new Error(weightBytes.left);
    if (labelBytes._tag === "Left") throw new Error(labelBytes.left);
    client.engine.loadTagger(language, spacy, weightBytes.right, labelBytes.right, symbols);
    return client;
  });
}

/** The engine with what it reads the text of `language` with: English's G2P data (misaki), or
 * nothing more for pt-BR and es, whose text eSpeak NG in the engine reads. Call it where text of
 * the language is first read (the load of a root, a narrator). */
export function textEngine(capabilities: EngineCapabilities, language: NarrationLanguage): Promise<EngineClient> {
  return language === "en" ? getG2pMemoized(capabilities) : getEngineMemoized(capabilities);
}
