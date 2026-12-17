// The engine component. An import of @beff/aula does no async work: a module that imports it (a
// worker, a test, a project) is ready at once. The entry compiles the core wasm files of the
// component (`compileEngine` of capability.ts), or gets them from its parent thread, and makes the
// client (`engineClient`) on its first use: `getEngine` of `EngineCapability`. The engine's
// functions are synchronous, so an operation awaits `getEngine()` before it calls them.

import { Capabilities, type Capability } from "@beff/diy";

import { instantiate } from "./generated/aula.js";
import type * as EngineExports from "./generated/interfaces/aula-engine-engine.js";
import type * as MusicExports from "./generated/interfaces/aula-engine-music.js";
import type * as SiteExports from "./generated/interfaces/aula-engine-site.js";
import type * as TtsExports from "./generated/interfaces/aula-engine-tts.js";
import * as host from "./host.ts";
import { fault } from "./errors.ts";
import type { LaziesCapability } from "./lazy.ts";
import type { NarrationLanguage } from "./voices.ts";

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
 * crates/aula-voice-tts), the music bed (`music`, crates/aula-stage/src/music.rs) and the paths
 * of a site (`site`, the crate of the site paths). Each
 * client is a new instance: two clients share no state. */
export interface EngineClient {
  readonly engine: typeof EngineExports;
  readonly tts: typeof TtsExports;
  readonly music: typeof MusicExports;
  readonly site: typeof SiteExports;
  /** True when `value` is the error of a WIT `result` of this engine (jco's ComponentError). */
  isComponentError(value: unknown): value is Error & { readonly payload: unknown };
  /** The bytes of the wasm memories of this engine now, all core instances together. A wasm
   * memory does not get smaller, so after a call this is the peak of that call and of the calls
   * before it. For aula's own stress bench. */
  memoryBytes(): number;
}

/** The compiled core modules of the engine, by file name. A `WebAssembly.Module` can be posted to
 * a thread: a worker gets them from its parent, and does not compile them again. */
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
    site: root.site,
    // oxlint-disable-next-line no-underscore-dangle -- the name that jco gives it
    isComponentError: (value) => root._util.isComponentError(value),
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
export type TaggerLanguage = "pt-BR" | "es";

/** The files of the tagger of a language that the asset host serves: its weights and its labels. */
export interface TaggerFiles {
  weights: Uint8Array;
  labels: Uint8Array;
}

/** Where an entry reads the files of the text data. Each is read only when the engine first needs
 * it. */
export interface TextFiles {
  /** A G2P data file, by its name (`G2P_FILES`). */
  readonly g2pFile: (name: string) => Promise<Uint8Array>;
  /** The asset-host files of the tagger of a language. */
  readonly taggerFiles: (language: TaggerLanguage) => Promise<TaggerFiles>;
}

/** Where the entry reads the files of the text data (`textData`). */
export type TextFilesCapability = Capability<"textFiles", TextFiles>;

/** The engine with the G2P data in it (English's text rules and tagger): each entry makes it one
 * time, on the first call (`textData`). The engine's G2P functions fail without the data. */
export type G2pCapability = Capability<"getG2p", () => Promise<EngineClient>>;

/** The engine with the tagger of a language in it, for the line breaks of captions: each entry
 * makes it one time for each language, on the first call for the language (`textData`). */
export type TaggerCapability = Capability<"getTagger", (language: NarrationLanguage) => Promise<EngineClient>>;

/** The G2P data and the taggers of the engine of `capabilities`, as lazies of its `lazies`
 * (`taggers`). */
export function textData(
  capabilities: Capabilities<EngineCapability | LaziesCapability | TextFilesCapability>,
): Capabilities<G2pCapability | TaggerCapability> {
  const getG2p = capabilities.lazies.async(async () => {
    const [client, [gold, silver, spacy, tagger, symbols]] = await Promise.all([
      capabilities.getEngine(),
      Promise.all(G2P_ORDER.map((name) => capabilities.textFiles.g2pFile(name))),
    ]);
    client.engine.loadG2pData(
      gold ?? fault("no G2P file gb_gold.bin"),
      silver ?? fault("no G2P file gb_silver.bin"),
      spacy ?? fault("no G2P file spacy_en.bin"),
      tagger ?? fault("no G2P file tagger.bin"),
      symbols ?? fault("no G2P file symbols.bin"),
    );
    return client;
  });
  return {
    getG2p,
    getTagger: taggers(Capabilities.extend(capabilities, Capabilities.create<G2pCapability>({ getG2p }))),
  };
}

/** The taggers of the engine of `capabilities` as a keyed lazy of its `lazies`. English's tagger
 * is in the G2P data (`getG2p`). The tagger of pt-BR or es reads its files, its tokenizer table
 * and the symbol table, and no file of English. */
export function taggers(
  capabilities: Capabilities<EngineCapability | G2pCapability | LaziesCapability | TextFilesCapability>,
): (language: NarrationLanguage) => Promise<EngineClient> {
  const load = async (language: TaggerLanguage, spacy: string): Promise<EngineClient> => {
    const [client, { weights, labels }, spacyBytes, symbols] = await Promise.all([
      capabilities.getEngine(),
      capabilities.textFiles.taggerFiles(language),
      capabilities.textFiles.g2pFile(spacy),
      capabilities.textFiles.g2pFile("symbols.bin"),
    ]);
    client.engine.loadTagger(language, spacyBytes, weights, labels, symbols);
    return client;
  };
  const made: Readonly<Record<NarrationLanguage, () => Promise<EngineClient>>> = {
    en: capabilities.getG2p,
    "pt-BR": () => load("pt-BR", "spacy_pt.bin"),
    es: () => load("es", "spacy_es.bin"),
  };
  return capabilities.lazies.keyed((language: NarrationLanguage) => made[language]());
}

/** The engine with what it reads the text of `language` with: English's G2P data (misaki), or
 * nothing more for pt-BR and es, whose text eSpeak NG in the engine reads. Call it where text of
 * the language is first read (the load of a root, a narrator). */
export function textEngine(
  capabilities: Capabilities<EngineCapability | G2pCapability>,
  language: NarrationLanguage,
): Promise<EngineClient> {
  return language === "en" ? capabilities.getG2p() : capabilities.getEngine();
}

/** The engine as a capability: each entry makes it one time, on the first call. */
export type EngineCapability = Capability<"getEngine", () => Promise<EngineClient>>;

/** The compiled core modules of the engine as a capability: the main thread and the page make
 * them one time, on the first call, for their workers. */
export type EngineModulesCapability = Capability<"getEngineModules", () => Promise<EngineModules>>;
