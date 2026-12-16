// The engine component, loaded on its first use. An import of @beff/aula does no async work: a
// module that imports it (a worker, a test, a project) is ready at once. `loadEngine()` compiles
// the core wasm files of the component and instantiates it with the host (host.ts) one time;
// each caller gets the same promise. The engine's functions are synchronous, so the operation
// that runs project code awaits `loadEngine()` first (`loadVideo`, `loadVideos`), and so does
// an entry file that calls the engine directly.

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as MusicExports from "./generated/interfaces/aula-engine-music.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import * as host from "./host.ts";
import { fault } from "./errors.ts";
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

/** The engine before `loadEngine()`: each use fails with the fix. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each property of the proxy throws
const unloaded = new Proxy({} as Engine, {
  get: (_, name): never =>
    fault(
      `the aula engine is not loaded (engine.${String(name)})`,
      'in a Vitest test, add "@beff/aula/vitest" to setupFiles',
    ),
});

/** The engine's functions: `unloaded` until `loadEngine()` is done. A live binding: the modules
 * that import it see the loaded engine. */
export let engine: Engine = unloaded;
/** The narrator's inference engine (crates/aula-voice-tts): `unloaded` until `loadEngine()` is done. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same proxy: each use throws
export let tts: Tts = unloaded as unknown as Tts;
/** The music bed (crates/aula-stage/src/music.rs): `unloaded` until `loadEngine()` is done. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same proxy: each use throws
export let music: Music = unloaded as unknown as Music;
let root: Root | undefined | null;
/** The memories of the core instances of the engine component: `engineMemoryBytes()` sums them. */
const memories = new Set<CoreMemory>();
let loading: Promise<void> | undefined | null;
/** The compiled core modules that `loadEngine` uses: given by `useEngineModules`, or compiled by
 * the load. */
const modules = new Map<string, CoreModule>();
let data: Promise<void> | undefined | null;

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

/** The compiled core modules of the engine, by file name, after `loadEngine()`: a worker thread
 * of the pool gets them (a `WebAssembly.Module` can be posted to a thread), so it does not
 * compile them again. Undefined before the load. */
export function engineModules(): Readonly<Record<string, unknown>> | undefined | null {
  return loading == null || modules.size < Object.keys(CORE).length ? undefined : Object.fromEntries(modules);
}

/** Gives the compiled core modules of `engineModules()` (of another thread) to the next
 * `loadEngine()`. A value that is not a compiled module is not used. */
export function useEngineModules(given: Readonly<Record<string, unknown>>): void {
  for (const [name, module] of Object.entries(given)) {
    if (module instanceof WebAssembly.Module && Object.hasOwn(CORE, name)) modules.set(name, module);
  }
}

let compiling: Promise<Readonly<Record<string, unknown>>> | undefined | null;

/** Compiles every core module. */
async function compileCoreModules(): Promise<Readonly<Record<string, unknown>>> {
  const names = Object.keys(CORE);
  const compiled = await Promise.all(names.map(async (name) => coreModule(name)));
  return Object.fromEntries(names.map((name, i) => [name, compiled[i]]));
}

/** Compiles the core modules of the engine with no load (one time), and gives them as
 * `engineModules()` does: the page of the player compiles them for its pool workers, and does not
 * load the engine itself. */
export function compileEngineModules(): Promise<Readonly<Record<string, unknown>>> {
  compiling ??= compileCoreModules();
  return compiling;
}

/** The compiled core module `name`: the given one, else compiled now. */
async function coreModule(name: string): Promise<CoreModule> {
  const given = modules.get(name);
  if (given != null) return given;
  const compiled = await compile(CORE[name] ?? fault(`the engine component has no core file ${name}`));
  modules.set(name, compiled);
  return compiled;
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

/** Instantiates the engine and keeps its root and parts. */
async function instantiateEngine(): Promise<void> {
  using shim = jspiShim();
  // jco's `instantiate` gives the root, or a promise of it when the core modules come from
  // a promise, as here.
  const loaded = await Promise.resolve(
    instantiate(
      (path) => coreModule(path),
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
  root = loaded;
  engine = loaded.engine;
  tts = loaded.tts;
  music = loaded.music;
}

/** Loads the engine: on the first call only; every call gives the same promise.
 *
 * jco's glue tests each export of the engine with `WebAssembly.promising` and drops the result
 * (`try { WebAssembly.promising(f) } catch {}`). Where there is no JSPI (Firefox,
 * Safari) each of these 185 tests throws, and a throw in the very long init function of the glue
 * costs about 25 ms: 5 s for the load. So while the glue runs, a missing `promising` is a
 * function that gives its argument back: the glue does the same, and the load takes about 0.1 s. */
export function loadEngine(): Promise<void> {
  loading ??= instantiateEngine();
  return loading;
}

/** The bytes of the wasm memories of the engine component now, all core instances together. A
 * wasm memory does not get smaller, so after a call this is the peak of that call and of the
 * calls before it. 0 before `loadEngine()`. For aula's own stress bench: it is not a part of
 * `@beff/aula`. */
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

/** The names of the G2P data files, in the order of `loadG2pData`. */
const G2P_ORDER = ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin", "symbols.bin"] as const;
/** The G2P data that `useG2pData` gave (another thread read it), by file name. */
const givenG2p = new Map<string, Uint8Array>();
let reading: Promise<Readonly<Record<string, Uint8Array>>> | undefined | null;

/** Reads the G2P data files, by file name. With `shared`, each file is in a
 * `SharedArrayBuffer`; else a worker gets a copy. */
async function readG2pData(shared: boolean): Promise<Readonly<Record<string, Uint8Array>>> {
  const files = await Promise.all(
    G2P_ORDER.map(async (name): Promise<[string, Uint8Array]> => {
      const read = await bytes(G2PDATA[name] ?? fault(`the G2P data has no file ${name}`));
      if (!shared) return [name, read];
      const copy = new Uint8Array(new SharedArrayBuffer(read.byteLength));
      copy.set(read);
      return [name, copy];
    }),
  );
  return Object.fromEntries(files);
}

/** Reads the G2P data files (one time), by file name. With `shared`, each file is in a
 * `SharedArrayBuffer`, which every worker of a pool reads with no copy (a page that is
 * cross-origin isolated); else a worker gets a copy. */
export function g2pData(shared: boolean): Promise<Readonly<Record<string, Uint8Array>>> {
  reading ??= readG2pData(shared);
  return reading;
}

/** Gives the G2P data of `g2pData()` (of another thread) to the next `initG2p()`. A value that is
 * not bytes is not used. */
export function useG2pData(given: Readonly<Record<string, unknown>>): void {
  for (const [name, value] of Object.entries(given)) {
    if (value instanceof Uint8Array && Object.hasOwn(G2PDATA, name)) givenG2p.set(name, value);
  }
}

/** The bytes of the G2P data file `name`: the given ones, else read now. */
const g2pFile = (name: string): Promise<Uint8Array> =>
  Promise.resolve(givenG2p.get(name) ?? bytes(G2PDATA[name] ?? fault(`the G2P data has no file ${name}`)));

/** Gives the G2P data files to the engine. */
async function loadG2pIntoEngine(): Promise<void> {
  const [gold, silver, spacy, tagger, symbols] = await Promise.all(G2P_ORDER.map(g2pFile));
  await loadEngine();
  engine.loadG2pData(
    gold ?? fault("no G2P file gb_gold.bin"),
    silver ?? fault("no G2P file gb_silver.bin"),
    spacy ?? fault("no G2P file spacy_en.bin"),
    tagger ?? fault("no G2P file tagger.bin"),
    symbols ?? fault("no G2P file symbols.bin"),
  );
}

/** Downloads the G2P's data and gives it to the engine, on the first call only: every call
 * gives the same promise. Call it after `loadEngine()` where words are read (the narrator,
 * the checks): the data is not compiled into the engine any more, so the engine's G2P
 * functions fail without it. */
export function initG2p(): Promise<void> {
  data ??= loadG2pIntoEngine();
  return data;
}

/** A narration language with a part-of-speech tagger: spaCy's `pt_core_news_sm` for pt-BR and
 * `es_core_news_sm` for es. */
export type TaggerLanguage = "pt-BR" | "es";

/** The tokenizer table of the tagger of each language, in the G2P data. */
const TAGGER_SPACY: Readonly<Record<TaggerLanguage, string>> = { "pt-BR": "spacy_pt.bin", es: "spacy_es.bin" };

/** The files of the tagger of a language that the asset host serves: its weights
 * (`tagger_pt.bin`, `tagger_es.bin`) and its labels (`labels_pt.txt`, `labels_es.txt`). */
export interface TaggerFiles {
  weights: Uint8Array;
  labels: Uint8Array;
}

/** Where this process or worker gets the files of the taggers: given by `useTaggerFiles`. */
let taggerSource: ((language: TaggerLanguage) => Promise<TaggerFiles>) | undefined | null;
/** The load of the tagger of each language, from its first `initTagger`. */
const taggers = new Map<TaggerLanguage, Promise<void>>();
/** The language of the narration that the host set last: the `language` of the root's
 * `aula.json`. `initTagger` loads only the tagger of this language. */
let narrationLanguage: NarrationLanguage | undefined | null;

/** Sets the language of the narration in the engine: the text rules that read a `say`
 * (the lexicon of its language, the plain text of a text voice, the word count of a sentence,
 * the estimate's rate) follow it. `narrationScript` and `estimateNarration` set it from their
 * project; the chapter runs set it from theirs. Only the tagger of this language can load. */
export function setNarrationLanguage(language: NarrationLanguage): void {
  narrationLanguage = language;
  engine.setNarrationLanguage(language);
}

/** Gives where this process or worker gets the files of the tagger of a language: the CLI's
 * asset cache, or the page's downloads in a worker of the page. It loads nothing:
 * `initTagger(language)` reads the files of the language on its first call. */
export function useTaggerFiles(source: (language: TaggerLanguage) => Promise<TaggerFiles>): void {
  taggerSource = source;
}

/** Gives the tagger of `language` to the engine. */
async function loadTaggerIntoEngine(language: TaggerLanguage): Promise<void> {
  const source =
    taggerSource ?? fault(`no source of the files of the ${language} tagger`, "the host calls useTaggerFiles() first");
  const [{ weights, labels }, spacy, symbols] = await Promise.all([
    source(language),
    g2pFile(TAGGER_SPACY[language]),
    g2pFile("symbols.bin"),
  ]);
  await loadEngine();
  engine.loadTagger(language, spacy, weights, labels, symbols);
}

/** Gives the tagger of `language` to the engine, on the first call for the language only: every
 * call gives the same promise. Call it where the tags of the language are first needed (its
 * caption breaks), not before: a root that never asks downloads nothing. A failed download
 * rejects with its URL and its reason. A language that is not the narration language (the
 * root's `aula.json`) is an error, and nothing loads: each tagger loads only for its own
 * language. */
export function initTagger(language: TaggerLanguage): Promise<void> {
  if (narrationLanguage !== language) {
    fault(
      `the ${language} tagger loads only for a root whose aula.json language is "${language}"; the narration language is "${narrationLanguage ?? "not set"}"`,
    );
  }
  let load = taggers.get(language);
  if (load == null) {
    load = loadTaggerIntoEngine(language);
    taggers.set(language, load);
  }
  return load;
}

/** Loads what the caption line breaks of `language` need, before the engine makes the captions
 * of a video in that language (`videoTimeline`): the tagger of pt-BR or es (`initTagger`),
 * nothing for English, whose tagger is in the G2P data. `language` is the video's language, the
 * `language` of its root's `aula.json`: it becomes the narration language, so only the tagger of
 * that language loads. */
export function initCaptions(language: NarrationLanguage): Promise<void> {
  if (language === "en") return Promise.resolve();
  setNarrationLanguage(language);
  return initTagger(language);
}

/** True when `value` is the error of a WIT `result` of the engine (jco's ComponentError). */
export function isComponentError(value: unknown): value is Error & { readonly payload: unknown } {
  // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives it
  return root != null && root._util.isComponentError(value);
}
