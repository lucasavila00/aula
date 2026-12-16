// The engine component. An import of @beff/aula does no async work: a module that imports it (a
// worker, a test, a project) is ready at once. The entry compiles the core wasm files of the
// component (`compileEngine`, from the files that it reads), or gets them from its parent thread,
// and makes the client (`engineClient`) on its first use: `getEngine` of `EngineCapability`. The
// engine's functions are synchronous, so an operation awaits `getEngine()` before it calls them.

import type { Capability } from "@beff/diy";

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as MusicExports from "./generated/interfaces/aula-engine-music.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import * as host from "./host.ts";
import { fault } from "./errors.ts";
import { Lazy } from "./lazy.ts";
import type { NarrationLanguage } from "./voices.ts";

type Engine = typeof EngineExports;
type Tts = typeof TtsExports;
type Music = typeof MusicExports;
type Root = Awaited<ReturnType<typeof instantiate>>;

/** A compiled core module. */
interface CoreModule {
  // The fields of the wasm module are the generated glue's business; aula only passes it on.
}
/** The part of the WebAssembly API that the load uses: the lib of this package (es2024, Node)
 * has no WebAssembly types, and it runs in Node and in the browser. */
declare const WebAssembly: {
  compile(bytes: Uint8Array | ArrayBuffer): Promise<CoreModule>;
  compileStreaming(source: Response): Promise<CoreModule>;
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
};

/** The G2P's data files: the prebuilt tables of crates/aula-voice-g2p, copied into
 * `generated/` by `scripts/engine-build.ts`. Each URL is written out, so that a bundler
 * finds the file, as with the core wasm files. */
const G2PDATA: Readonly<Record<string, URL>> = {
  "gb_gold.bin": new URL("./generated/gb_gold.bin", import.meta.url),
  "gb_silver.bin": new URL("./generated/gb_silver.bin", import.meta.url),
  "spacy_en.bin": new URL("./generated/spacy_en.bin", import.meta.url),
  "tagger.bin": new URL("./generated/tagger.bin", import.meta.url),
  "symbols.bin": new URL("./generated/symbols.bin", import.meta.url),
  "spacy_pt.bin": new URL("./generated/spacy_pt.bin", import.meta.url),
  "spacy_es.bin": new URL("./generated/spacy_es.bin", import.meta.url),
};

/** The engine component: its functions (`engine`), the narrator's inference engine (`tts`,
 * crates/aula-voice-tts) and the music bed (`music`, crates/aula-stage/src/music.rs). Each
 * client is a new instance: two clients share no state. */
export interface EngineClient {
  readonly engine: Engine;
  readonly tts: Tts;
  readonly music: Music;
  /** True when `value` is the error of a WIT `result` of this engine (jco's ComponentError). */
  isComponentError(value: unknown): value is Error & { readonly payload: unknown };
  /** The bytes of the wasm memories of this engine now, all core instances together. A wasm
   * memory does not get smaller, so after a call this is the peak of that call and of the calls
   * before it. For aula's own stress bench. */
  memoryBytes(): number;
}

/** The engine as a capability: each entry makes it one time, on the first call. */
export type EngineCapability = Capability<"getEngine", () => Promise<EngineClient>>;

/** The compiled core modules of the engine, by file name. A `WebAssembly.Module` can be posted to
 * a thread: a worker gets them from its parent, and does not compile them again. */
export type EngineModules = Readonly<Record<string, unknown>>;

/** The compiled core modules of the engine as a capability: the main thread and the page make
 * them one time, on the first call, for their workers. */
export type EngineModulesCapability = Capability<"getEngineModules", () => Promise<EngineModules>>;

/** Reads a file of this package: its bytes in Node, or the response of its download on the page.
 * The entry gives it. */
export type EngineFile = (url: URL) => Promise<Uint8Array<ArrayBuffer> | Response>;

/** The compiled core module of the file at `url`. */
async function compile(file: EngineFile, url: URL): Promise<CoreModule> {
  const read = await file(url);
  if (read instanceof Uint8Array) return WebAssembly.compile(read);
  if (!read.ok) throw new Error(`${url.href}: HTTP ${String(read.status)}`);
  return read.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(read)
    : WebAssembly.compile(await read.arrayBuffer());
}

/** Compiles each core module of the engine from the files that `file` reads. */
export async function compileEngine(file: EngineFile): Promise<EngineModules> {
  const names = Object.keys(CORE);
  const compiled = await Promise.all(
    names.map(async (name) => compile(file, CORE[name] ?? fault(`the engine component has no core file ${name}`))),
  );
  return Object.fromEntries(names.map((name, i) => [name, compiled[i]]));
}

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

/** A new instance of the engine from its compiled core modules (`compileEngine`, or the modules
 * that a parent thread posted). It keeps no state outside the client.
 *
 * jco's glue tests each export of the engine with `WebAssembly.promising` and drops the result
 * (`try { WebAssembly.promising(f) } catch {}`). Where there is no JSPI (Firefox,
 * Safari) each of these 185 tests throws, and a throw in the very long init function of the glue
 * costs about 25 ms: 5 s for the load. So while the glue runs, a missing `promising` is a
 * function that gives its argument back: the glue does the same, and the load takes about 0.1 s. */
export async function engineClient(modules: EngineModules): Promise<EngineClient> {
  const memories = new Set<CoreMemory>();
  const coreModule = (name: string): CoreModule => {
    const module = modules[name];
    if (!(module instanceof WebAssembly.Module)) fault(`the engine has no compiled core module ${name}`);
    return module;
  };
  using shim = jspiShim();
  // jco's `instantiate` gives the root, or a promise of it when the core modules come from
  // a promise, as here.
  const root: Root = await Promise.resolve(
    instantiate(
      async (path) => coreModule(path),
      { "aula:engine/host": host, "aula:engine/types": {} },
      async (module: CoreModule, imports?: Record<string, unknown> | null | undefined) => {
        const instance = await WebAssembly.instantiate(module, imports);
        for (const value of Object.values<unknown>(instance.exports)) {
          if (value instanceof WebAssembly.Memory) memories.add(value);
        }
        return instance;
      },
    ),
  );
  return {
    engine: root.engine,
    tts: root.tts,
    music: root.music,
    // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives it
    isComponentError: (value) => root._util.isComponentError(value),
    memoryBytes: () => {
      let sum = 0;
      for (const memory of memories) sum += memory.buffer.byteLength;
      return sum;
    },
  };
}

/** The bytes at `url`: a file in Node, else a download. */
async function bytes(url: URL): Promise<Uint8Array<ArrayBuffer>> {
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    return readFile(url);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url.href}: HTTP ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The names of the G2P data files of English, in the order of `loadG2pData`. */
const G2P_ORDER = ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin", "symbols.bin"] as const;
/** The names of the G2P data files: the files of `generated/` that the engine reads on demand. */
export const G2P_FILES: readonly string[] = Object.keys(G2PDATA);

/** Reads the G2P data file `name`. */
export function readG2pFile(name: string): Promise<Uint8Array<ArrayBuffer>> {
  return bytes(G2PDATA[name] ?? fault(`the G2P data has no file ${name}`));
}

/** Where this process or worker gets a G2P data file: read here, or given by `useG2pFiles`. */
let g2pSource: (name: string) => Promise<Uint8Array> = readG2pFile;

/** Gives where this worker gets each G2P data file by its name (the page read it one time). It
 * loads nothing: a file is asked for when the engine first needs it. */
export function useG2pFiles(source: (name: string) => Promise<Uint8Array>): void {
  g2pSource = source;
}

/** Gives the G2P data files to `client`. */
async function loadG2pIntoEngine(client: EngineClient): Promise<void> {
  const [gold, silver, spacy, tagger, symbols] = await Promise.all(G2P_ORDER.map((name) => g2pSource(name)));
  client.engine.loadG2pData(
    gold ?? fault("no G2P file gb_gold.bin"),
    silver ?? fault("no G2P file gb_silver.bin"),
    spacy ?? fault("no G2P file spacy_en.bin"),
    tagger ?? fault("no G2P file tagger.bin"),
    symbols ?? fault("no G2P file symbols.bin"),
  );
}

/** A narration language whose tagger is a file of the asset host: spaCy's `pt_core_news_sm` for
 * pt-BR and `es_core_news_sm` for es. */
export type TaggerLanguage = "pt-BR" | "es";

/** The files of the tagger of a language that the asset host serves: its weights and its labels. */
export interface TaggerFiles {
  weights: Uint8Array;
  labels: Uint8Array;
}

/** Where this process or worker gets the files of the taggers: given by `useTaggerFiles`. */
let taggerSource: ((language: TaggerLanguage) => Promise<TaggerFiles>) | undefined | null;

/** Gives where this process or worker gets the files of the tagger of a language: the CLI's
 * asset cache, or the page's downloads in a worker of the page. It loads nothing. */
export function useTaggerFiles(source: (language: TaggerLanguage) => Promise<TaggerFiles>): void {
  taggerSource = source;
}

/** Gives the tagger of `language` (its asset-host files, and its tokenizer table and the symbol
 * table of the G2P data) to `client`. */
async function loadTagger(client: EngineClient, language: TaggerLanguage, spacy: string): Promise<void> {
  const source =
    taggerSource ?? fault(`no source of the files of the ${language} tagger`, "the host calls useTaggerFiles() first");
  const [{ weights, labels }, spacyBytes, symbols] = await Promise.all([
    source(language),
    g2pSource(spacy),
    g2pSource("symbols.bin"),
  ]);
  client.engine.loadTagger(language, spacyBytes, weights, labels, symbols);
}

/** The lazies of the data of the engines: they live as long as the process or the worker, so
 * the scope is never closed, and what it makes (the data in an engine) has nothing to close. */
const lazies = Lazy.scope();

/** The data that an engine reads the text of each language with, loaded on demand: `g2p` for
 * the G2P data, `text` for its text rules (the lexicon, the limits, the phonemes) and `tags` for
 * the line breaks of its captions. English's are both the G2P data (misaki, with its tagger);
 * pt-BR and es read their text with eSpeak NG, in the engine, and tag it with their tagger. */
interface EngineData {
  readonly g2p: () => Promise<void>;
  readonly text: (language: NarrationLanguage) => Promise<void>;
  readonly tags: (language: NarrationLanguage) => Promise<void>;
}

/** The data of each engine: an engine is a new instance, with no data. */
const engineData = new WeakMap<EngineClient, EngineData>();

/** The data of `client`. */
function dataOf(client: EngineClient): EngineData {
  const known = engineData.get(client);
  if (known != null) return known;
  const g2p = lazies.async(() => loadG2pIntoEngine(client));
  const languages: Readonly<Record<NarrationLanguage, { text: () => Promise<void>; tags: () => Promise<void> }>> = {
    en: { text: g2p, tags: g2p },
    "pt-BR": { text: () => Promise.resolve(), tags: () => loadTagger(client, "pt-BR", "spacy_pt.bin") },
    es: { text: () => Promise.resolve(), tags: () => loadTagger(client, "es", "spacy_es.bin") },
  };
  const made: EngineData = {
    g2p,
    text: lazies.keyed((language: NarrationLanguage) => languages[language].text()),
    tags: lazies.keyed((language: NarrationLanguage) => languages[language].tags()),
  };
  engineData.set(client, made);
  return made;
}

/** Gives the G2P data to `client`, on the first call only: every call gives the same promise.
 * Call it where words are read (the narrator, the checks): the data is not compiled into the
 * engine, so the engine's G2P functions fail without it. */
export function initG2p(client: EngineClient): Promise<void> {
  return dataOf(client).g2p();
}

/** Gives `client` what it reads the text of `language` with, on the first call for the
 * language only. Call it where text of the language is first read (the load of a root, a
 * narrator), not before. */
export function initText(client: EngineClient, language: NarrationLanguage): Promise<void> {
  return dataOf(client).text(language);
}

/** Gives the tagger of `language` to `client`, on the first call for the language only. Call
 * it where the tags of the language are first needed (the captions of a video), not before. A
 * failed download rejects with its URL and its reason. */
export function initTagger(client: EngineClient, language: NarrationLanguage): Promise<void> {
  return dataOf(client).tags(language);
}
